import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SelfAgent } from '@selfxyz/agent-sdk';
import { privateKeyToAccount } from 'viem/accounts';
import { z } from 'zod';
import { PassportClient, type PassportResponse } from '../client/passportClient.js';
import { NETWORKS, type NetworkName } from '../networks.js';

// stdout is the MCP channel. Anything human-readable goes to stderr, and keys are never printed.
const env = (name: string) => process.env[name]?.trim() || undefined;
const networkName = (env('NETWORK') ?? 'mainnet') as NetworkName;
const network = NETWORKS[networkName];
const gateway = env('GATEWAY_URL')?.replace(/\/+$/, '');
const selfKey = env('SELF_AGENT_PRIVATE_KEY');
const buyerKey = env('BUYER_PRIVATE_KEY') as `0x${string}` | undefined;
if (!network || !gateway) {
  console.error('Set GATEWAY_URL, and NETWORK to mainnet or testnet.');
  process.exit(1);
}

const client = new PassportClient(
  gateway,
  selfKey ? new SelfAgent({ privateKey: selfKey, network: networkName }) : null,
  buyerKey && {
    account: privateKeyToAccount(buyerKey),
    network,
    maxUsdPerCall: env('BUYER_MAX_USD_PER_CALL') ?? '0.10',
    sessionBudgetUsd: env('BUYER_SESSION_BUDGET_USD') ?? '0.50',
  },
);

async function run(path: string) {
  try {
    const r: PassportResponse = selfKey && buyerKey ? await client.getPaying(path) : await client.get(path);
    const out = { status: r.status, quotaRemaining: r.quotaRemaining, receipt: r.receipt, sessionSpentUsd: client.spentUsd, result: r.body };
    return { isError: r.status >= 400, content: [{ type: 'text' as const, text: JSON.stringify(out, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'request failed';
    return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ error: message, sessionSpentUsd: client.spentUsd }) }] };
  }
}

const server = new McpServer({ name: 'syra-passport-gate', version: '0.1.0' });

server.registerTool(
  'passport_gate_info',
  {
    description:
      'Free. Show Syra Passport Gate prices, Celo network, payTo address, free calls per human and Self Agent ID policy. Use first, before any paid tool, to see what a call costs.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  () => run('/v1/info'),
);

server.registerTool(
  'lp_pools',
  {
    description:
      'Rank Meteora LP pools on Solana by fee APR, TVL, volume or fees, with a risk band and a 0-100 heuristic score whose inputs are listed per pool. Use when comparing LP venues. Needs a Self-verified agent. Uses the human’s free calls first, then pays over x402 on Celo within the configured caps. Data and heuristics, not financial advice.',
    inputSchema: {
      sort: z.enum(['apr', 'tvl', 'volume', 'fees']).optional().describe('Sort key. Default apr.'),
      quote: z.enum(['all', 'sol', 'usdc']).optional().describe('Quote token filter. Default all.'),
      minTvl: z.number().min(0).optional().describe('Minimum pool TVL in USD. Default 0.'),
      limit: z.number().int().min(1).max(100).optional().describe('Pools to return. Default 25.'),
    },
    annotations: { readOnlyHint: false },
  },
  (args) => {
    const q = new URLSearchParams(Object.entries(args).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    return run(`/v1/lp/pools${q.size ? `?${q}` : ''}`);
  },
);

server.registerTool(
  'token_check',
  {
    description:
      'One SAFE / CAUTION / AVOID verdict with reasons for a Solana token mint. Use before routing or acting on a mint. Needs a Self-verified agent. Uses the human’s free calls first, then pays over x402 on Celo within the configured caps. Data and heuristics, not financial advice.',
    inputSchema: { mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).describe('Solana token mint address.') },
    annotations: { readOnlyHint: false },
  },
  ({ mint }) => run(`/v1/token/check?mint=${mint}`),
);

await server.connect(new StdioServerTransport());
