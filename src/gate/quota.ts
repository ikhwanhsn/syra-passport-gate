import { createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Quota key for a human. Nullifiers are public on the Self registry, so a plain hash could be reversed by hashing
 * every known nullifier; the secret salt (HMAC key) prevents that.
 */
export function humanKey(nullifier: bigint, salt: string): string {
  return createHmac('sha256', salt).update(nullifier.toString()).digest('hex');
}

/** Pluggable counter. Async so that a shared store (for example Redis) can implement it. */
export interface QuotaStore {
  getUsed(day: string, key: string): Promise<number>;
  increment(day: string, key: string): Promise<number>;
}

export class MemoryQuotaStore implements QuotaStore {
  protected day = '';
  protected used = new Map<string, number>();

  async getUsed(day: string, key: string): Promise<number> {
    this.roll(day);
    return this.used.get(key) ?? 0;
  }

  async increment(day: string, key: string): Promise<number> {
    this.roll(day);
    if (day < this.day) return 0; // yesterday's call finishing after midnight
    const n = (this.used.get(key) ?? 0) + 1;
    this.used.set(key, n);
    this.changed();
    return n;
  }

  protected roll(day: string): void {
    if (day > this.day) {
      this.day = day;
      this.used.clear();
    }
  }

  protected changed(): void {}
}

/** Survives restarts on a persistent disk. Single process only. */
export class FileQuotaStore extends MemoryQuotaStore {
  constructor(private readonly path: string) {
    super();
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw err;
    }
    // A corrupt file throws: silently resetting would hand everyone a new free quota.
    const data = JSON.parse(text) as { day: string; used: Record<string, number> };
    this.day = data.day;
    this.used = new Map(Object.entries(data.used));
  }

  protected override changed(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify({ day: this.day, used: Object.fromEntries(this.used) }), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}

export interface FreeCall {
  /** Free calls left for this human, counting this one as used. */
  remaining: number;
  /** Counts the call. Only after a successful upstream response. */
  commit(): Promise<void>;
  /** Gives the slot back, so a failed call costs the human nothing. */
  release(): void;
}

/**
 * Free calls per human per UTC day. Slots are reserved before the upstream call and committed after it, so a burst of
 * parallel requests cannot exceed the limit while a failed call still is not charged against it.
 */
export class HumanQuota {
  private readonly pending = new Map<string, number>();
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly store: QuotaStore,
    readonly limit: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async remaining(key: string): Promise<number> {
    const day = this.day();
    return this.left(await this.store.getUsed(day, key), `${day}:${key}`);
  }

  /** Returns null when the human has no free calls left. */
  reserve(key: string): Promise<FreeCall | null> {
    return this.locked(key, async () => {
      const day = this.day();
      const pendingKey = `${day}:${key}`;
      const left = this.left(await this.store.getUsed(day, key), pendingKey);
      if (left <= 0) return null;
      this.bump(pendingKey, 1);
      let done = false;
      return {
        remaining: left - 1,
        commit: () =>
          this.locked(key, async () => {
            if (done) return;
            done = true;
            try {
              await this.store.increment(day, key);
            } finally {
              this.bump(pendingKey, -1);
            }
          }),
        release: () => {
          if (done) return;
          done = true;
          this.bump(pendingKey, -1);
        },
      };
    });
  }

  private left(used: number, pendingKey: string): number {
    return Math.max(0, this.limit - used - (this.pending.get(pendingKey) ?? 0));
  }

  private bump(pendingKey: string, by: number): void {
    const n = (this.pending.get(pendingKey) ?? 0) + by;
    if (n > 0) this.pending.set(pendingKey, n);
    else this.pending.delete(pendingKey);
  }

  private day(): string {
    return this.now().toISOString().slice(0, 10);
  }

  private locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.locks.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => undefined);
    this.locks.set(key, tail);
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    });
    return run;
  }
}
