import type { SelfAgent } from '@selfxyz/agent-sdk';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import type { PrivateKeyAccount } from 'viem/accounts';
import { baseUnitsToUsd, usdToBaseUnits } from '../money.js';
import type { CeloNetwork } from '../networks.js';
import { readSettlementTx } from '../upstream/live.js';

/**
 * A fetch that signs every attempt as a Self agent.
 *
 * Why not wrapFetchWithPayment(agent.fetch.bind(agent), client): the x402 client calls its fetch with a Request object,
 * while SelfAgent.fetch (SDK 0.3.1) expects a URL string and throws on a Request. This unpacks the Request, so the
 * paid retry gets a fresh timestamp and signature over the same path, query and body.
 */
export function selfSignedFetch(agent: Pick<SelfAgent, 'fetch'>): typeof fetch {
  let lastMs = 0;
  return async (input, init) => {
    const req = new Request(input, init);
    const body = req.body ? await req.text() : undefined;
    // Signatures are deterministic per millisecond; two identical ones would be rejected as a replay.
    while (Date.now() <= lastMs) await new Promise((r) => setTimeout(r, 1));
    lastMs = Date.now();
    return agent.fetch(req.url, {
      method: req.method,
      headers: Object.fromEntries(req.headers),
      body,
      redirect: 'error', // never hand a signature to another host
      signal: req.signal,
    });
  };
}

export interface BuyerOptions {
  account: PrivateKeyAccount;
  network: CeloNetwork;
  maxUsdPerCall: string;
  sessionBudgetUsd: string;
}

export interface PassportResponse {
  status: number;
  body: unknown;
  agentId: string | null;
  quotaRemaining: string | null;
  receipt: { transaction: string; explorer: string; amountUsd: string } | null;
}

/** Caps spending across every agent that shares one buyer wallet. */
export class SpendTracker {
  private spent = 0n;
  private reserved = 0n;
  private readonly budget: bigint;
  constructor(budgetUsd: string) {
    this.budget = usdToBaseUnits(budgetUsd);
  }
  tryReserve(amount: bigint): boolean {
    if (this.spent + this.reserved + amount > this.budget) return false;
    this.reserved += amount;
    return true;
  }
  settle(amount: bigint, paid: boolean): void {
    this.reserved -= amount;
    if (paid) this.spent += amount;
  }
  get spentUsd(): string {
    return baseUnitsToUsd(this.spent);
  }
}

export class PassportClient {
  constructor(
    private readonly baseUrl: string,
    private readonly agent: Pick<SelfAgent, 'fetch'> | null,
    private readonly buyer?: BuyerOptions,
    private readonly tracker = new SpendTracker(buyer?.sessionBudgetUsd ?? '0'),
  ) {}

  get spentUsd(): string {
    return this.tracker.spentUsd;
  }

  /** Never pays. Returns 402 bodies as they are. */
  get(path: string): Promise<PassportResponse> {
    return this.read(path, this.agent ? selfSignedFetch(this.agent) : fetch, null);
  }

  /** Pays a 402 if there is one, within the caps. */
  async getPaying(path: string): Promise<PassportResponse> {
    const { agent, buyer } = this;
    if (!agent || !buyer) throw new Error('Paying needs a Self agent key and a buyer key');
    const cap = usdToBaseUnits(buyer.maxUsdPerCall);
    const known = new Set(buyer.network.assets.map((a) => a.address.toLowerCase()));
    let amount = 0n;

    const client = new x402Client();
    client.setSpendControls({
      allowedAssets: buyer.network.assets.map((a) => ({
        network: buyer.network.caip2,
        asset: a.address,
        maxAmountPerPayment: cap.toString(),
      })),
      maxAmountPerPayment: `$${buyer.maxUsdPerCall}`,
    });
    client.registerPolicy((_v, reqs) =>
      reqs.filter((r) => r.network === buyer.network.caip2 && known.has(r.asset.toLowerCase())),
    );
    client.register(buyer.network.caip2, new ExactEvmScheme(buyer.account, { rpcUrl: buyer.network.rpcUrl }));
    client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
      const want = BigInt(selectedRequirements.amount);
      if (!this.tracker.tryReserve(want)) return { abort: true, reason: 'session budget reached' };
      amount = want;
    });

    let paid = true; // once signed, assume spent unless the server clearly refused
    try {
      const out = await this.read(path, wrapFetchWithPayment(selfSignedFetch(agent), client), () => amount);
      paid = out.receipt !== null || out.status < 400;
      return out;
    } finally {
      if (amount > 0n) this.tracker.settle(amount, paid);
    }
  }

  private async read(path: string, f: typeof fetch, amount: (() => bigint) | null): Promise<PassportResponse> {
    const res = await f(`${this.baseUrl}${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // keep text
    }
    const tx = amount && res.ok ? readSettlementTx(res.headers) : undefined;
    return {
      status: res.status,
      body,
      agentId: res.headers.get('x-passport-agent-id'),
      quotaRemaining: res.headers.get('x-passport-human-quota-remaining'),
      receipt:
        tx && this.buyer
          ? { transaction: tx, explorer: this.buyer.network.explorerTx + tx, amountUsd: baseUnitsToUsd(amount!()) }
          : null,
    };
  }
}
