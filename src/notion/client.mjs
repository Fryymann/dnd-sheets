// Notion access for the repo's scripts: token loading, a shared throttle (Notion allows ~3 requests/s)
// and retries on 429/5xx. Every method of the official client is wrapped, including nested ones
// such as blocks.children.list.
import { Client } from "@notionhq/client";
import { existsSync } from "node:fs";

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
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

export async function withRetry(fn, { retries = 4, baseMs = 500, sleep = realSleep } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !RETRY_STATUS.has(err && err.status)) throw err;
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

function wrap(target, call) {
  return new Proxy(target, {
    get(obj, key) {
      const v = obj[key];
      if (typeof v === "function") return (...args) => call(() => v.apply(obj, args));
      if (v && typeof v === "object") return wrap(v, call);
      return v;
    },
  });
}

export function makeClient({ token, fetchImpl } = {}) {
  if (!token) {
    if (existsSync(".env")) process.loadEnvFile(".env");
    token = loadToken();
  }
  return wrapClient(new Client({ auth: token, ...(fetchImpl ? { fetch: fetchImpl } : {}) }));
}

// Wraps any client-shaped object (the real one, or a test fake) with the shared throttle and retries.
export function wrapClient(api, { sleep = realSleep, perSecond = 3 } = {}) {
  const throttle = makeThrottle({ perSecond, sleep });
  return wrap(api, (fn) => withRetry(() => throttle(fn), { sleep }));
}
