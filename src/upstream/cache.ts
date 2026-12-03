import type { UpstreamAdapter, UpstreamResult } from './adapter.js';

/** Caches successes per params and shares one upstream call between identical concurrent requests. */
export class TtlCache {
  private readonly entries = new Map<string, { value: UpstreamResult<unknown>; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<UpstreamResult<unknown>>>();

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxEntries = 500,
  ) {}

  async get<T>(key: string, free: boolean | undefined, load: () => Promise<UpstreamResult<T>>): Promise<UpstreamResult<T>> {
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > this.now()) return hit.value as UpstreamResult<T>;
    // A paying caller must not inherit a free call's budget refusal, so in-flight sharing is per billing mode.
    const flight = `${key}|${free ? 'free' : 'paid'}`;
    const running = this.inflight.get(flight);
    if (running) return running as Promise<UpstreamResult<T>>;
    const p = load()
      .then((value) => {
        this.entries.delete(key);
        if (this.entries.size >= this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
        this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
        return value;
      })
      .finally(() => this.inflight.delete(flight));
    this.inflight.set(flight, p);
    return p;
  }
}

export function withCache(inner: UpstreamAdapter, ttlMs = 60_000, now: () => number = Date.now): UpstreamAdapter {
  const cache = new TtlCache(ttlMs, now);
  return {
    mode: inner.mode,
    lpPools: (p, free) => cache.get(`lp|${p.sort}|${p.quote}|${p.minTvl}|${p.limit}`, free, () => inner.lpPools(p, free)),
    tokenCheck: (p, free) => cache.get(`token|${p.mint}`, free, () => inner.tokenCheck(p, free)),
  };
}
