// Notion access for the repo's scripts: token loading, a shared throttle (Notion allows ~3 requests/s)
// and retries on 429/5xx. Every method of the official client is wrapped, including nested ones
// such as blocks.children.list.
import { Client } from "@notionhq/client";
import { existsSync } from "node:fs";

// 429/529: the server refused the work, so any call may be repeated. 5xx: the work may have happened, so only
// reads are repeated (a repeated create or append would leave a duplicate row or block).
const RETRY_ALWAYS = new Set([429, 529]);
const RETRY_READS = new Set([500, 502, 503, 504]);
const isRead = (path) => /(^|\.)(retrieve|list|query|search)$/.test(path);
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function loadToken(env = process.env) {
  const t = env.NOTION_TOKEN;
  if (!t) throw new Error("NOTION_TOKEN is not set. Copy .env.example to .env.");
  return t;
}

function retryAfterMs(err) {
  const h = err && err.headers;
  const v = h && (typeof h.get === "function" ? h.get("retry-after") : h["retry-after"]);
  const s = parseFloat(v);
  return Number.isFinite(s) ? s * 1000 : null;
}

export async function withRetry(fn, { retries = 4, baseMs = 500, sleep = realSleep, read = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const st = err && err.status;
      if (attempt >= retries || !(RETRY_ALWAYS.has(st) || (read && RETRY_READS.has(st)))) throw err;
      await sleep(retryAfterMs(err) ?? baseMs * 2 ** attempt);
    }
  }
}

// Starts at most `perSecond` calls in any one-second window.
export function makeThrottle({ perSecond = 3, now = Date.now, sleep = realSleep } = {}) {
  const gap = Math.ceil(1000 / perSecond);
  let next = 0;
  return async (fn) => {
    const t = now();
    const at = Math.max(t, next);
    next = at + gap;
    if (at > t) await sleep(at - t);
    return fn();
  };
}

function wrap(target, call, path = "") {
  return new Proxy(target, {
    get(obj, key) {
      const v = obj[key];
      const here = path ? path + "." + String(key) : String(key);
      if (typeof v === "function") return (...args) => call(() => v.apply(obj, args), here);
      if (v && typeof v === "object") return wrap(v, call, here);
      return v;
    },
  });
}

export function makeClient({ token, fetchImpl } = {}) {
  if (!token) {
    if (existsSync(".env")) process.loadEnvFile(".env");
    token = loadToken();
  }
  // The SDK's own retries are off: they would stack with these and run outside the throttle.
  return wrapClient(new Client({ auth: token, retry: false, ...(fetchImpl ? { fetch: fetchImpl } : {}) }));
}

// Wraps any client-shaped object (the real one, or a test fake) with the shared throttle and retries.
export function wrapClient(api, { sleep = realSleep, perSecond = 3 } = {}) {
  const throttle = makeThrottle({ perSecond, sleep });
  return wrap(api, (fn, path) => withRetry(() => throttle(fn), { sleep, read: isRead(path) }));
}
