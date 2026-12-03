import { ExactEvmScheme } from '@x402/evm/exact/client';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import type { PaymentRequirements } from '@x402/core/types';
import { privateKeyToAccount } from 'viem/accounts';
import type { z } from 'zod';
import type { Config } from '../config.js';
import { usdToBaseUnits } from '../money.js';
import {
  lpPoolsResponse,
  parseUpstream,
  tokenSafetyResponse,
  UpstreamBudgetError,
  UpstreamError,
  type UpstreamAdapter,
} from './adapter.js';
import { UpstreamBudget } from './budget.js';

export const SYRA_API = 'https://api.syraa.fun';
export const BASE_NETWORK = 'eip155:8453';
export const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

export interface LiveOptions {
  payerKey: `0x${string}`;
  budget: UpstreamBudget;
  maxUpstreamUsd: { lpPools: string; tokenCheck: string };
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Called with the settlement tx hash, when the upstream returns one. */
  onPaid?: (receipt: { amount: string; transaction: string | undefined }) => void;
}

/**
 * Keeps only Syra's plain Base USDC offer.
 *
 * The live 402 lists two offers with the same network and asset. The first one is a Circle Gateway batched offer
 * (extra.name = "GatewayWalletBatched"); the stock client would pick it and sign for the wrong EIP-712 domain.
 */
export function selectBaseUsdc(accepts: PaymentRequirements[]): PaymentRequirements[] {
  return accepts.filter(
    (r) =>
      r.scheme === 'exact' &&
      r.network === BASE_NETWORK &&
      r.asset.toLowerCase() === BASE_USDC.toLowerCase() &&
      r.extra?.name === 'USD Coin' &&
      r.extra?.version === '2' &&
      r.maxTimeoutSeconds <= 600,
  );
}

export function createLiveAdapter(opts: LiveOptions): UpstreamAdapter {
  const account = privateKeyToAccount(opts.payerKey);
  const base = opts.baseUrl ?? SYRA_API;
  const rawFetch = opts.fetchImpl ?? fetch;

  async function call<T>(path: string, query: Record<string, string>, schema: z.ZodType<T>, routeMaxUsd: string, free: boolean | undefined): Promise<T> {
    const url = `${base}${path}?${new URLSearchParams(query)}`;
    const routeMax = usdToBaseUnits(routeMaxUsd);
    let amount = 0n;
    let refusal: UpstreamBudgetError | undefined;

    // One client per call, so the reserved amount belongs to exactly this request.
    const client = new x402Client();
    client.setSpendControls({
      allowedAssets: [{ network: BASE_NETWORK, asset: BASE_USDC, maxAmountPerPayment: routeMax.toString() }],
      maxAmountPerPayment: `$${routeMaxUsd}`,
    });
    client.registerPolicy((_v, reqs) => selectBaseUsdc(reqs));
    client.register(BASE_NETWORK, new ExactEvmScheme(account));
    client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
      try {
        amount = BigInt(selectedRequirements.amount);
        opts.budget.reserve(amount, routeMax, free);
      } catch (err) {
        if (err instanceof UpstreamBudgetError) refusal = err;
        return { abort: true, reason: 'upstream budget' };
      }
    });

    let res: Response;
    try {
      res = await wrapFetchWithPayment(rawFetch, client)(url, {
        headers: { accept: 'application/json', 'x-syra-channel': 'sdk' },
        redirect: 'error',
        signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
      });
    } catch (err) {
      if (refusal) throw refusal;
      const message = err instanceof Error ? err.message : '';
      // Raised by the client before signing when the offer is over our caps.
      if (/spendControls/i.test(message)) throw new UpstreamBudgetError(`Upstream offer for ${path} is over the spend cap`);
      throw new UpstreamError(`Upstream ${path} could not be reached or paid`);
    }
    if (!res.ok) throw new UpstreamError(`Upstream ${path} answered ${res.status}`);
    if (amount > 0n) opts.onPaid?.({ amount: amount.toString(), transaction: readSettlementTx(res.headers) });
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new UpstreamError(`Upstream ${path} did not return JSON`);
    }
    return parseUpstream(schema, body, path);
  }

  return {
    mode: 'live',
    lpPools: async (p, free) => {
      const query = { sort: p.sort, quote: p.quote, minTvl: String(p.minTvl), limit: String(p.limit) };
      const r = await call('/defi/lp-scanner', query, lpPoolsResponse, opts.maxUpstreamUsd.lpPools, free);
      return { data: r.data, fetchedAt: Date.now() };
    },
    tokenCheck: async (p, free) => {
      const r = await call('/token/safety', { mint: p.mint }, tokenSafetyResponse, opts.maxUpstreamUsd.tokenCheck, free);
      return { data: r.data, fetchedAt: Date.now() };
    },
  };
}

export function readSettlementTx(headers: Headers): string | undefined {
  const raw = headers.get('payment-response') ?? headers.get('x-payment-response');
  if (!raw) return undefined;
  try {
    const tx = (JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as { transaction?: unknown }).transaction;
    return typeof tx === 'string' && tx ? tx : undefined;
  } catch {
    return undefined;
  }
}

export function createLiveFromConfig(config: Config, onPaid?: LiveOptions['onPaid']): UpstreamAdapter {
  if (!config.upstream.payerKey) throw new Error('UPSTREAM_PAYER_PRIVATE_KEY is required for live upstream');
  return createLiveAdapter({
    payerKey: config.upstream.payerKey,
    budget: new UpstreamBudget(config.upstream.maxUsdPerCall, config.upstream.dailyBudgetUsd),
    maxUpstreamUsd: {
      lpPools: config.routes.lpPools.maxUpstreamUsd,
      tokenCheck: config.routes.tokenCheck.maxUpstreamUsd,
    },
    onPaid,
  });
}
