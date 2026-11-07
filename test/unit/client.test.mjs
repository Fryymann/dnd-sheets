import { test } from "node:test";
import assert from "node:assert/strict";
import { withRetry, loadToken, makeThrottle } from "../../src/notion/client.mjs";

const httpError = (status, headers = {}) => Object.assign(new Error("HTTP " + status), { status, headers });

test("withRetry retries a 429 with exponential backoff, then returns the value", async () => {
  const waits = [];
  let calls = 0;
  const v = await withRetry(async () => { if (++calls <= 2) throw httpError(429); return "ok"; }, { sleep: async (ms) => waits.push(ms) });
  assert.equal(v, "ok");
  assert.deepEqual(waits, [500, 1000]);
});

test("withRetry honors retry-after seconds", async () => {
  const waits = [];
  let calls = 0;
  await withRetry(async () => { if (++calls === 1) throw httpError(429, { "retry-after": "3" }); return 1; }, { sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(waits, [3000]);
});

test("withRetry does not retry a 400", async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw httpError(400); }, { sleep: async () => {} }), /HTTP 400/);
  assert.equal(calls, 1);
});

test("withRetry gives up after 4 retries and rethrows the last error", async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw httpError(503); }, { sleep: async () => {} }), /HTTP 503/);
  assert.equal(calls, 5);
});

test("loadToken throws a clear message when the token is missing", () => {
  assert.throws(() => loadToken({}), { message: "NOTION_TOKEN is not set. Copy .env.example to .env." });
  assert.equal(loadToken({ NOTION_TOKEN: "secret_x" }), "secret_x");
});

test("throttle lets at most 3 calls start per second", async () => {
  // Fake timers: sleeps queue up; the loop below advances time to the earliest one.
  let now = 0;
  const timers = [];
  const clock = { now: () => now, sleep: (ms) => new Promise((r) => timers.push({ at: now + ms, r })) };
  const throttle = makeThrottle({ perSecond: 3, ...clock });
  const starts = [];
  const all = Promise.all(Array.from({ length: 7 }, (_, i) => throttle(async () => { starts[i] = now; })));
  for (;;) {
    await new Promise((r) => setImmediate(r));
    if (!timers.length) break;
    timers.sort((a, b) => a.at - b.at);
    const t = timers.shift();
    now = t.at;
    t.r();
  }
  await all;
  for (let i = 3; i < 7; i++) assert.ok(starts[i] - starts[i - 3] >= 1000, `calls ${i - 3} and ${i} start <1 s apart: ${starts}`);
  assert.ok(starts[6] >= 2000, "7th call must start no earlier than 2 s: " + starts.join(","));
});

test("a 5xx on a write is not retried (it may have gone through); on a read it is", async () => {
  const { wrapClient } = await import("../../src/notion/client.mjs");
  let creates = 0, queries = 0;
  const api = {
    pages: { create: async () => { creates++; throw httpError(502); } },
    dataSources: { query: async () => { if (++queries === 1) throw httpError(502); return { results: [] }; } },
  };
  const c = wrapClient(api, { sleep: async () => {}, perSecond: 1000 });
  await assert.rejects(c.pages.create({}), /HTTP 502/);
  assert.equal(creates, 1);
  assert.deepEqual(await c.dataSources.query({}), { results: [] });
  assert.equal(queries, 2);
});

test("429 and 529 are retried for writes too (the server didn't do the work)", async () => {
  const { wrapClient } = await import("../../src/notion/client.mjs");
  let n = 0;
  const api = { blocks: { children: { append: async () => { n++; if (n === 1) throw httpError(429); if (n === 2) throw httpError(529); return "ok"; } } } };
  const c = wrapClient(api, { sleep: async () => {}, perSecond: 1000 });
  assert.equal(await c.blocks.children.append({}), "ok");
  assert.equal(n, 3);
});
