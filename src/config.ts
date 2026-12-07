import { randomBytes } from 'node:crypto';
import { getAddress, isAddress, type Address } from 'viem';
import { z } from 'zod';
import { assertPaymentAsset, NETWORKS, type CeloNetwork } from './networks.js';
import { usdToBaseUnits } from './money.js';

const network = z.enum(['mainnet', 'testnet']);
const flag = z.enum(['0', '1']).default('0').transform((v) => v === '1');
const usd = (def: string) =>
  z.string().default(def).refine((v) => /^\d+(\.\d+)?$/.test(v) && usdToBaseUnits(v) > 0n, 'must be a positive USD amount');
const posInt = (def: number) => z.coerce.number().int().positive().default(def);

const schema = z.object({
  NODE_ENV: z.string().optional(),
  NETWORK: network.default('mainnet'),
  X402_NETWORK: network.optional(),
  SELF_NETWORK: network.optional(),
  PORT: posInt(8787),
  PUBLIC_BASE_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:8787'),
  SELF_RPC_URL: z.url({ protocol: /^https?$/ }).optional(),
  SELLER_PAY_TO: z.string().refine((v) => isAddress(v), 'must be an EVM address').optional(),
  X402_API_KEY: z.string().optional(),
  PRICE_LP_POOLS_USD: usd('0.05'),
  PRICE_TOKEN_CHECK_USD: usd('0.03'),
  FREE_CALLS_PER_HUMAN: z.coerce.number().int().min(0).max(1000).default(3),
  QUOTA_SALT: z.string().min(16, 'must be at least 16 characters').optional(),
  QUOTA_STORE: z.enum(['memory', 'file']).default('memory'),
  QUOTA_FILE: z.string().default('.data/quota.json'),
  MAX_PAID_CALLS_PER_HUMAN_PER_DAY: z.coerce.number().int().min(0).max(100_000).default(200),
  REQUIRE_OFAC: flag,
  RATE_LIMIT_PER_MINUTE: posInt(60),
  IP_RATE_LIMIT_PER_MINUTE: posInt(300),
  ERC8004_AGENT_ID: z.string().regex(/^\d+$/).optional(),
  SELF_AGENT_ID: z.string().regex(/^\d+$/).optional(),
  RECEIPTS_FROM_BLOCK: z.string().regex(/^\d+$/, 'must be a block number').optional(),
  MCP_SERVICE_URL: z.url({ protocol: /^https?$/ }).optional(),
  UPSTREAM_MODE: z.enum(['fixture', 'live']).default('fixture'),
  UPSTREAM_PAYER_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'must be a 32-byte hex key').optional(),
  UPSTREAM_MAX_USD_PER_CALL: usd('0.05'),
  UPSTREAM_DAILY_BUDGET_USD: usd('2'),
  ALLOW_UPSTREAM_SPEND: flag,
  ALLOW_FIXTURE_ON_MAINNET: flag,
  DEV_FAKE_VERIFIER: flag,
  DEV_VERIFIED_AGENTS: z.string().default(''),
});

/** Approximate facilitator charge per settlement (GET /api/config: pricePerTxMicro 4000). */
export const FACILITATOR_COST_BASE_UNITS = 4000n;

export type RouteId = 'lpPools' | 'tokenCheck';

export interface RouteEconomics {
  path: string;
  priceUsd: string;
  priceBaseUnits: bigint;
  /** The most this route may ever pay the Syra upstream for one call. */
  maxUpstreamUsd: string;
}

export interface Config {
  network: CeloNetwork;
  port: number;
  publicBaseUrl: string;
  selfRpcUrl: string;
  payTo: Address;
  x402ApiKey: string | undefined;
  /** True when no seller wallet is configured: prices are shown but can never be paid. */
  paymentsDisabled: boolean;
  routes: Record<RouteId, RouteEconomics>;
  freeCallsPerHuman: number;
  quotaSalt: string;
  quotaStore: 'memory' | 'file';
  quotaFile: string;
  /** Daily cap on paid calls per human across all their agents, so a runaway agent cannot drain its human. 0 = off. */
  maxPaidCallsPerHuman: number;
  requireOfac: boolean;
  rateLimitPerMinute: number;
  ipRateLimitPerMinute: number;
  erc8004AgentId: string | undefined;
  selfAgentId: string | undefined;
  /** Block to start reading settled x402 payments to PayTo from, so /v1/receipts survives restarts. Unset = off. */
  receiptsFromBlock: bigint | undefined;
  mcpServiceUrl: string | undefined;
  upstream: {
    mode: 'fixture' | 'live';
    payerKey: `0x${string}` | undefined;
    maxUsdPerCall: string;
    dailyBudgetUsd: string;
  };
  devFakeVerifier: boolean;
  devVerifiedAgents: string;
}

const PLACEHOLDER_PAY_TO = getAddress('0x000000000000000000000000000000000000dEaD');

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // .env.example ships empty values; treat them as unset.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    // Report names and messages only. Values may be secrets.
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const net = NETWORKS[e.NETWORK];

  const problems: string[] = [];
  if ((e.X402_NETWORK ?? e.NETWORK) !== e.NETWORK) problems.push('X402_NETWORK must match NETWORK');
  if ((e.SELF_NETWORK ?? e.NETWORK) !== e.NETWORK)
    problems.push('SELF_NETWORK must match NETWORK (mock-passport identities must never unlock mainnet)');
  if (e.DEV_FAKE_VERIFIER && (e.NETWORK === 'mainnet' || e.NODE_ENV === 'production'))
    problems.push('DEV_FAKE_VERIFIER is refused on mainnet and in production');
  const devOnly = e.DEV_FAKE_VERIFIER;
  if (!devOnly) {
    if (!e.SELLER_PAY_TO) problems.push('SELLER_PAY_TO is required');
    if (!e.X402_API_KEY) problems.push('X402_API_KEY is required (create it at https://x402.celo.org)');
    if (!e.QUOTA_SALT) problems.push('QUOTA_SALT is required (at least 16 random characters)');
  }
  if (e.NETWORK === 'mainnet' && e.UPSTREAM_MODE === 'fixture' && !e.ALLOW_FIXTURE_ON_MAINNET)
    problems.push('UPSTREAM_MODE=fixture on mainnet would sell example data for real money; set ALLOW_FIXTURE_ON_MAINNET=1 to accept that');
  if (e.UPSTREAM_MODE === 'live') {
    if (!e.UPSTREAM_PAYER_PRIVATE_KEY) problems.push('UPSTREAM_PAYER_PRIVATE_KEY is required for UPSTREAM_MODE=live');
    if (!e.ALLOW_UPSTREAM_SPEND) problems.push('ALLOW_UPSTREAM_SPEND=1 is required for UPSTREAM_MODE=live');
  }

  const route = (path: string, priceUsd: string, maxUpstreamUsd: string): RouteEconomics => {
    const priceBaseUnits = usdToBaseUnits(priceUsd);
    if (priceBaseUnits < usdToBaseUnits(maxUpstreamUsd) + FACILITATOR_COST_BASE_UNITS)
      problems.push(`Price $${priceUsd} for ${path} does not cover max upstream $${maxUpstreamUsd} plus settlement`);
    return { path, priceUsd, priceBaseUnits, maxUpstreamUsd };
  };
  const routes = {
    lpPools: route('/v1/lp/pools', e.PRICE_LP_POOLS_USD, '0.03'),
    tokenCheck: route('/v1/token/check', e.PRICE_TOKEN_CHECK_USD, '0.02'),
  };
  for (const a of net.assets) assertPaymentAsset(a.address, a.decimals);

  if (problems.length) throw new Error(`Invalid configuration:\n${problems.map((p) => `  ${p}`).join('\n')}`);

  return {
    network: net,
    port: e.PORT,
    publicBaseUrl: e.PUBLIC_BASE_URL.replace(/\/+$/, ''),
    selfRpcUrl: e.SELF_RPC_URL ?? net.rpcUrl,
    payTo: e.SELLER_PAY_TO ? getAddress(e.SELLER_PAY_TO) : PLACEHOLDER_PAY_TO,
    x402ApiKey: e.X402_API_KEY,
    paymentsDisabled: !e.SELLER_PAY_TO || !e.X402_API_KEY,
    routes,
    freeCallsPerHuman: e.FREE_CALLS_PER_HUMAN,
    quotaSalt: e.QUOTA_SALT ?? randomBytes(32).toString('hex'),
    quotaStore: e.QUOTA_STORE,
    quotaFile: e.QUOTA_FILE,
    maxPaidCallsPerHuman: e.MAX_PAID_CALLS_PER_HUMAN_PER_DAY,
    requireOfac: e.REQUIRE_OFAC,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    ipRateLimitPerMinute: e.IP_RATE_LIMIT_PER_MINUTE,
    erc8004AgentId: e.ERC8004_AGENT_ID,
    selfAgentId: e.SELF_AGENT_ID,
    receiptsFromBlock: e.RECEIPTS_FROM_BLOCK === undefined ? undefined : BigInt(e.RECEIPTS_FROM_BLOCK),
    mcpServiceUrl: e.MCP_SERVICE_URL,
    upstream: {
      mode: e.UPSTREAM_MODE,
      payerKey: e.UPSTREAM_PAYER_PRIVATE_KEY as `0x${string}` | undefined,
      maxUsdPerCall: e.UPSTREAM_MAX_USD_PER_CALL,
      dailyBudgetUsd: e.UPSTREAM_DAILY_BUDGET_USD,
    },
    devFakeVerifier: e.DEV_FAKE_VERIFIER,
    devVerifiedAgents: e.DEV_VERIFIED_AGENTS,
  };
}
