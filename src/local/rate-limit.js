// src/local/rate-limit.js — Local fixed-window rate limiters matching wrangler.example.toml

export function createRateLimiter({ limit, periodSec }) {
  const max = Number(limit) > 0 ? Number(limit) : 30;
  const periodMs = (Number(periodSec) > 0 ? Number(periodSec) : 60) * 1000;
  const buckets = new Map();
  let lastPrune = Date.now();

  return {
    async limit({ key }) {
      const now = Date.now();
      if (now - lastPrune > periodMs || buckets.size > 10000) {
        for (const [k, b] of buckets.entries()) {
          if (b.resetAt <= now) buckets.delete(k);
        }
        lastPrune = now;
      }

      const k = String(key || "anon");
      let entry = buckets.get(k);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + periodMs };
        buckets.set(k, entry);
      }

      if (entry.count >= max) {
        return { success: false };
      }
      entry.count += 1;
      return { success: true };
    },
    _reset() {
      buckets.clear();
    }
  };
}

export function createLocalRateLimiters(overrides = {}) {
  return {
    RL_WRITE: createRateLimiter({ limit: 30, periodSec: 60, ...(overrides.RL_WRITE || {}) }),
    RL_AUTH: createRateLimiter({ limit: 10, periodSec: 60, ...(overrides.RL_AUTH || {}) }),
    RL_MCP: createRateLimiter({ limit: 120, periodSec: 60, ...(overrides.RL_MCP || {}) })
  };
}
