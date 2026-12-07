import { getAddress, type Address, type Hash } from 'viem';
import { describe, expect, it } from 'vitest';
import { createChainReceipts, MAX_LOG_RANGE, type ChainReader, type ChainReceipts } from '../src/chainReceipts.js';
import { loadConfig } from '../src/config.js';
import { receiptsHandler, statsHandler } from '../src/routes/public.js';
import { GatewayStats, type Receipt } from '../src/stats.js';

const PAY_TO = getAddress('0x532f967b02f2Cb4021fBf9a24f641caE81bE3C31');
const PAYER = getAddress('0xE16ca5414635603FCD9698b030839869dFA75692');
const config = loadConfig({ NETWORK: 'mainnet', SELLER_PAY_TO: PAY_TO, DEV_FAKE_VERIFIER: '', ALLOW_FIXTURE_ON_MAINNET: '1', X402_API_KEY: 'k', QUOTA_SALT: 'x'.repeat(16) });
const USDT = config.network.assets.find((a) => a.symbol === 'USDT')!.address;
const AUTH_USED = '0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5';
const topic = (a: Address) => `0x${a.slice(2).toLowerCase().padStart(64, '0')}`;
const h = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hash;

interface FakeTx {
  hash: Hash;
  block: bigint;
  token: Address;
  from: Address;
  value: bigint;
  status?: string;
  eip3009?: boolean;
}

function fakeChain(txs: FakeTx[], head: bigint, opts: { failOnce?: boolean } = {}) {
  const ranges: [bigint, bigint][] = [];
  let fail = opts.failOnce ?? false;
  const reader: ChainReader = {
    getBlockNumber: async () => head,
    getLogs: async ({ address, args, fromBlock, toBlock }) => {
      if (toBlock - fromBlock + 1n > MAX_LOG_RANGE) throw new Error('range too large');
      if (fail) {
        fail = false;
        throw new Error('rpc down');
      }
      ranges.push([fromBlock, toBlock]);
      return txs
        .filter((t) => t.token.toLowerCase() === address.toLowerCase() && args.to === PAY_TO && t.block >= fromBlock && t.block <= toBlock)
        .map((t) => ({ transactionHash: t.hash, blockNumber: t.block, args: { from: t.from, to: PAY_TO, value: t.value } }));
    },
    getTransactionReceipt: async ({ hash }) => {
      const t = txs.find((x) => x.hash === hash)!;
      return {
        status: t.status ?? 'success',
        logs: t.eip3009 === false ? [] : [{ address: t.token, topics: [AUTH_USED, topic(t.from), h(1)] }],
      };
    },
    getBlock: async ({ blockNumber }) => ({ timestamp: 1_796_000_000n + blockNumber }),
  };
  return { reader, ranges };
}

describe('receipts rebuilt from Celo', () => {
  it('lists x402 settlements to PayTo, newest first, and skips plain or failed transfers', async () => {
    const { reader } = fakeChain(
      [
        { hash: h(10), block: 1_000n, token: USDT, from: PAYER, value: 50_000n },
        { hash: h(11), block: 7_000n, token: USDT, from: PAYER, value: 30_000n },
        { hash: h(12), block: 2_000n, token: USDT, from: PAYER, value: 9_000_000n, eip3009: false }, // plain transfer
        { hash: h(13), block: 3_000n, token: USDT, from: PAYER, value: 50_000n, status: 'reverted' },
      ],
      8_000n,
    );
    const chain = createChainReceipts(config, reader, 500n);
    await chain.refresh();
    const list = chain.list();
    expect(list.map((r) => r.tx)).toEqual([h(11), h(10)]);
    expect(list[1]).toMatchObject({ amountUsd: '0.05', asset: 'USDT', payer: PAYER, agentId: null, source: 'chain', network: 'eip155:42220' });
    expect(list[1]!.explorer).toBe(`https://celoscan.io/tx/${h(10)}`);
  });

  it('reads in ranges of at most 5000 blocks, then only new blocks', async () => {
    const { reader, ranges } = fakeChain([], 12_000n);
    const chain = createChainReceipts(config, reader, 1n);
    await chain.refresh();
    const perAsset = ranges.filter((_, i) => i % config.network.assets.length === 0);
    expect(perAsset).toEqual([
      [1n, 5000n],
      [5001n, 10000n],
      [10001n, 12000n],
    ]);
    ranges.length = 0;
    await chain.refresh();
    expect(ranges).toEqual([]);
  });

  it('keeps its place when the RPC fails and recovers on the next refresh', async () => {
    const errors: string[] = [];
    const { reader } = fakeChain([{ hash: h(20), block: 100n, token: USDT, from: PAYER, value: 50_000n }], 200n, { failOnce: true });
    const chain = createChainReceipts(config, reader, 1n, (m) => errors.push(m));
    await chain.refresh();
    expect(chain.list()).toEqual([]);
    expect(errors).toEqual(['rpc down']);
    await chain.refresh();
    expect(chain.list().map((r) => r.tx)).toEqual([h(20)]);
  });
});

describe('/v1/receipts and /v1/stats with chain receipts', () => {
  const call = (handler: ReturnType<typeof receiptsHandler>) => {
    let body: unknown;
    handler({} as never, { json: (b: unknown) => (body = b) } as never, () => {});
    return body as Record<string, unknown>;
  };
  const chainWith = (list: ReturnType<ChainReceipts['list']>): ChainReceipts => ({ list: () => list, refresh: async () => {}, start() {}, stop() {} });
  const own: Receipt = {
    tx: h(10),
    network: 'eip155:42220',
    explorer: `https://celoscan.io/tx/${h(10)}`,
    path: '/v1/lp/pools',
    amountUsd: '0.05',
    asset: 'USDT',
    payer: PAYER,
    agentId: '296',
    agentAddress: PAYER,
    at: '2026-12-07T04:57:47.440Z',
  };
  const fromChain = (n: number, at: string) => ({
    tx: h(n),
    network: 'eip155:42220',
    explorer: '',
    amountUsd: '0.05',
    asset: 'USDT',
    payer: PAYER,
    at,
    block: String(n),
    path: null,
    agentId: null,
    agentAddress: null,
    source: 'chain' as const,
  });

  it('after a restart the chain fills /v1/receipts', () => {
    const body = call(receiptsHandler(new GatewayStats(), chainWith([fromChain(10, own.at)])));
    expect(body.receipts).toEqual([expect.objectContaining({ tx: h(10), source: 'chain', agentId: null })]);
  });

  it('prefers the gateway row (with its Self agent) over the chain row for the same tx', () => {
    const stats = new GatewayStats();
    stats.servedPaid(own, 50_000);
    const body = call(receiptsHandler(stats, chainWith([fromChain(10, own.at), fromChain(11, '2026-12-08T00:00:00.000Z')])));
    expect(body.receipts).toEqual([
      expect.objectContaining({ tx: h(11), source: 'chain' }),
      expect.objectContaining({ tx: h(10), source: 'gateway', agentId: '296' }),
    ]);
  });

  it('stats report the payments seen on chain', () => {
    const body = call(statsHandler(config, new GatewayStats(), chainWith([fromChain(10, own.at), fromChain(11, own.at)])));
    expect(body.paidOnChain).toEqual({ count: 2, usd: '0.10' });
    expect(call(statsHandler(config, new GatewayStats())).paidOnChain).toBeNull();
  });
});
