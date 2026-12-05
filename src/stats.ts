import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** One settled x402 payment. Every field is already public on-chain or in /v1/info. */
export interface Receipt {
  tx: string;
  network: string;
  explorer: string;
  path: string;
  amountUsd: string;
  asset: string;
  /** Wallet that paid, as reported by the facilitator. */
  payer: string | null;
  /** Self Agent ID of the agent that made the call, and the key that signed it. */
  agentId: string;
  agentAddress: string;
  at: string;
}

interface State {
  since: string;
  day: string;
  rejected: Record<string, number>;
  rateLimited: number;
  quoted: number;
  free: number;
  paid: number;
  failed: number;
  paidUsdMicros: number;
  /** HMAC quota keys of humans seen today. Only the count is ever published. */
  humansToday: string[];
  humansAllTime: number;
  receipts: Receipt[];
}

export interface StatsSnapshot {
  since: string;
  day: string;
  requests: {
    rejectedNoHuman: number;
    rejectedByReason: Record<string, number>;
    rateLimited: number;
    quotedPrice: number;
    servedFree: number;
    servedPaid: number;
    failedNotCharged: number;
  };
  paidUsd: string;
  distinctHumansToday: number;
  distinctHumansAllTime: number;
}

/**
 * Public counters for /v1/stats and /v1/receipts. Counts only: no IPs, query strings or nullifiers.
 * With a file path the counters survive restarts (single process, like FileQuotaStore).
 */
export class GatewayStats {
  private s: State;
  private seen: Set<string>;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly file?: string,
    private readonly now: () => Date = () => new Date(),
    private readonly maxReceipts = 50,
  ) {
    this.s = this.load() ?? {
      since: this.now().toISOString(),
      day: this.today(),
      rejected: {},
      rateLimited: 0,
      quoted: 0,
      free: 0,
      paid: 0,
      failed: 0,
      paidUsdMicros: 0,
      humansToday: [],
      humansAllTime: 0,
      receipts: [],
    };
    this.seen = new Set(this.s.humansToday);
  }

  rejected(code: string): void {
    this.s.rejected[code] = (this.s.rejected[code] ?? 0) + 1;
    this.changed();
  }

  rateLimited(): void {
    this.s.rateLimited++;
    this.changed();
  }

  quoted(): void {
    this.s.quoted++;
    this.changed();
  }

  failed(): void {
    this.s.failed++;
    this.changed();
  }

  servedFree(): void {
    this.s.free++;
    this.changed();
  }

  servedPaid(receipt: Receipt, amountMicros: number): void {
    this.s.paid++;
    this.s.paidUsdMicros += amountMicros;
    this.s.receipts.unshift(receipt);
    this.s.receipts.length = Math.min(this.s.receipts.length, this.maxReceipts);
    this.changed();
  }

  sawHuman(key: string): void {
    this.roll();
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.s.humansToday.push(key);
    this.changed();
  }

  /** Counts a human the first time they are seen on any day. Approximate: it only remembers today's keys. */
  private roll(): void {
    const day = this.today();
    if (day === this.s.day) return;
    this.s.humansAllTime += this.seen.size;
    this.s.day = day;
    this.s.humansToday = [];
    this.seen = new Set();
  }

  receipt(tx: string): Receipt | undefined {
    const want = tx.toLowerCase();
    return this.s.receipts.find((r) => r.tx.toLowerCase() === want);
  }

  receipts(): Receipt[] {
    return [...this.s.receipts];
  }

  snapshot(): StatsSnapshot {
    this.roll();
    const rejectedNoHuman = Object.values(this.s.rejected).reduce((a, b) => a + b, 0);
    return {
      since: this.s.since,
      day: this.s.day,
      requests: {
        rejectedNoHuman,
        rejectedByReason: { ...this.s.rejected },
        rateLimited: this.s.rateLimited,
        quotedPrice: this.s.quoted,
        servedFree: this.s.free,
        servedPaid: this.s.paid,
        failedNotCharged: this.s.failed,
      },
      paidUsd: (this.s.paidUsdMicros / 1e6).toFixed(2),
      distinctHumansToday: this.seen.size,
      distinctHumansAllTime: this.s.humansAllTime + this.seen.size,
    };
  }

  /** Writes at most every 2 seconds, so a flood of rejected requests does not become a flood of disk writes. */
  private changed(): void {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, 2_000);
    this.timer.unref();
  }

  flush(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.s), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  private load(): State | undefined {
    if (!this.file) return undefined;
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as State;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  private today(): string {
    return this.now().toISOString().slice(0, 10);
  }
}
