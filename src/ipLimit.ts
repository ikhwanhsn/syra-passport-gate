import type { RequestHandler } from 'express';

/** Fixed-window limit per IP. Runs before the gate so signed garbage cannot flood the registry RPC or replay cache. */
export function ipRateLimit(perMinute: number, now: () => number = Date.now): RequestHandler {
  let windowStart = 0;
  let hits = new Map<string, number>();
  return (req, res, next) => {
    if (now() - windowStart >= 60_000) {
      windowStart = now();
      hits = new Map();
    }
    const ip = req.ip ?? 'unknown';
    const n = (hits.get(ip) ?? 0) + 1;
    hits.set(ip, n);
    if (n > perMinute) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((windowStart + 60_000 - now()) / 1000))));
      res.status(429).json({ error: 'rate_limited', reason: `Rate limit exceeded (${perMinute}/min per IP)` });
      return;
    }
    next();
  };
}
