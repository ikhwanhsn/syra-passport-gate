import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keccak256, stringToBytes, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import { PassportClient, type BuyerOptions } from '../src/client/passportClient.js';
import { loadConfig } from '../src/config.js';
import { NETWORKS } from '../src/networks.js';
import { summarize } from '../src/reputation.js';
import { GatewayStats } from '../src/stats.js';
import { HUMAN_1, HUMAN_2, LP, newAgent, PAY_TO, start } from './helpers.js';

const net = NETWORKS.testnet;
const TX = '0x' + 'ab'.repeat(32);
const buyer = (): BuyerOptions => ({
  account: privateKeyToAccount(generatePrivateKey()),
  network: net,
  maxUsdPerCall: '0.10',
  sessionBudgetUsd: '1.00',
  balanceOf: async () => 0n,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test reads arbitrary JSON fields
const json = async (url: string) => (await fetch(url)).json() as Promise<Record<string, any>>;

describe('public stats and receipts', () => {
  const a1 = newAgent();
  const a2 = newAgent();
  const agents = [
    { address: a1.address, agentId: 1n, nullifier: HUMAN_1 },
    { address: a2.address, agentId: 2n, nullifier: HUMAN_1 },
  ];

  it('counts rejections by reason, free calls, and one human for two agents', async () => {
    const h = await start(agents);
    await fetch(h.url + LP);
    await newAgent().fetch(h.url + LP);
    expect((await a1.fetch(h.url + LP)).status).toBe(200);
    expect((await a2.fetch(h.url + LP)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    const s = await json(h.url + '/v1/stats');
    expect(s.requests).toMatchObject({
      rejectedNoHuman: 2,
      rejectedByReason: { NO_HEADERS: 1, NOT_REGISTERED: 1 },
      servedFree: 2,
      servedPaid: 0,
    });
    expect(s.distinctHumansToday).toBe(1);
    const text = JSON.stringify(s);
    for (const leak of [HUMAN_1.toString(), a1.address]) expect(text).not.toContain(leak);
  });

  it('lists a paid call with its Celo transaction, amount, asset and agent', async () => {
    const h = await start(agents, { env: { FREE_CALLS_PER_HUMAN: '0' } });
    const r = await new PassportClient(h.url, a1, buyer()).getPaying(LP);
    expect(r.status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    const { receipts } = await json(h.url + '/v1/receipts');
    expect(receipts).toEqual([
      expect.objectContaining({
        tx: TX,
        explorer: net.explorerTx + TX,
        path: '/v1/lp/pools',
        amountUsd: '0.05',
        asset: 'USDC',
        agentId: '1',
        agentAddress: a1.address,
      }),
    ]);
    expect((await json(h.url + '/v1/stats')).requests).toMatchObject({ servedPaid: 1, quotedPrice: 1 });
    expect((await json(h.url + '/v1/stats')).paidUsd).toBe('0.05');
  });
});

describe('ERC-8004 feedback with proof of payment', () => {
  const a1 = newAgent();
  const agents = [{ address: a1.address, agentId: 7n, nullifier: HUMAN_1 }];

  it('is refused until the gateway has an ERC-8004 identity', async () => {
    const h = await start(agents);
    expect((await fetch(`${h.url}/v1/feedback/${TX}?value=90`)).status).toBe(404);
  });

  it('builds a hash-checked file that names the paying Self agent as the rater', async () => {
    const h = await start(agents, { env: { FREE_CALLS_PER_HUMAN: '0', ERC8004_AGENT_ID: '42' } });
    expect((await new PassportClient(h.url, a1, buyer()).getPaying(LP)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));

    expect((await fetch(`${h.url}/v1/feedback/${TX}?value=101`)).status).toBe(400);
    expect((await fetch(`${h.url}/v1/feedback/0x${'cd'.repeat(32)}?value=90`)).status).toBe(404);

    const f = await json(`${h.url}/v1/feedback/${TX}?value=90`);
    expect(f.sendFrom).toBe(a1.address);
    expect(f.registry).toBe(`eip155:11142220:${net.erc8004Reputation}`);
    expect(f.call.args).toMatchObject({ agentId: '42', value: 90, valueDecimals: 0, tag1: 'starred', tag2: '/v1/lp/pools' });
    expect(f.file).toMatchObject({
      agentId: 42,
      clientAddress: `eip155:11142220:${a1.address}`,
      proofOfPayment: { txHash: TX, toAddress: PAY_TO, chainId: '11142220' },
      selfAgentId: { agentId: 7 },
    });
    const body = await (await fetch(f.call.args.feedbackURI.replace(/^http:\/\/localhost:8787/, h.url))).text();
    expect(keccak256(stringToBytes(body))).toBe(f.call.args.feedbackHash);
  });
});

describe('per-human spend cap', () => {
  const a1 = newAgent();
  const a2 = newAgent();
  const other = newAgent();
  const agents = [
    { address: a1.address, agentId: 1n, nullifier: HUMAN_1 },
    { address: a2.address, agentId: 2n, nullifier: HUMAN_1 },
    { address: other.address, agentId: 3n, nullifier: HUMAN_2 },
  ];
  const env = { FREE_CALLS_PER_HUMAN: '0', MAX_PAID_CALLS_PER_HUMAN_PER_DAY: '1' };

  it('a price quote does not use the cap; a served paid call does, across all agents of the human', async () => {
    const h = await start(agents, { env });
    for (let i = 0; i < 2; i++) {
      const q = await a1.fetch(h.url + LP);
      expect(q.status).toBe(402);
      expect(q.headers.get('x-passport-human-paid-calls-remaining')).toBe('0');
    }
    expect((await new PassportClient(h.url, a1, buyer()).getPaying(LP)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));

    const capped = await a2.fetch(h.url + LP);
    expect(capped.status).toBe(429);
    expect(capped.headers.get('payment-required')).toBeNull();
    expect(Number(capped.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await capped.json()).toMatchObject({ error: 'human_daily_cap' });
    expect(h.facilitator.settle).toHaveLength(1);

    expect((await other.fetch(h.url + LP)).status).toBe(402);
  });
});

describe('Self proof policy', () => {
  it('reports when the human proof expires and warns within 30 days', async () => {
    const soon = newAgent();
    const later = newAgent();
    const h = await start([
      { address: soon.address, agentId: 1n, nullifier: HUMAN_1, expiresInDays: 10 },
      { address: later.address, agentId: 2n, nullifier: HUMAN_2 },
    ]);
    const r1 = await soon.fetch(h.url + LP);
    expect(r1.headers.get('x-passport-proof-warning')).toMatch(/30 days/);
    expect(await r1.json()).toMatchObject({ passport: { agentId: '1', proofExpiringSoon: true } });
    const r2 = await later.fetch(h.url + LP);
    expect(r2.headers.get('x-passport-proof-warning')).toBeNull();
    expect(Date.parse(r2.headers.get('x-passport-proof-expires-at')!)).toBeGreaterThan(Date.now() + 80 * 86_400_000);
  });

  it('with REQUIRE_OFAC, refuses failed screening and fails closed when credentials cannot be read', async () => {
    const ok = newAgent();
    const flagged = newAgent();
    const unreadable = newAgent();
    const h = await start(
      [
        { address: ok.address, agentId: 1n, nullifier: HUMAN_1 },
        { address: flagged.address, agentId: 2n, nullifier: HUMAN_2, ofac: false },
        { address: unreadable.address, agentId: 3n, nullifier: HUMAN_2 + 1n, ofac: 'unreadable' },
      ],
      { env: { REQUIRE_OFAC: '1' }, requireOfac: true },
    );
    expect((await ok.fetch(h.url + LP)).status).toBe(200);
    const f = await flagged.fetch(h.url + LP);
    expect(f.status).toBe(403);
    expect(await f.json()).toMatchObject({ code: 'OFAC' });
    const u = await unreadable.fetch(h.url + LP);
    expect(u.status).toBe(503);
    expect(h.upstream.calls).toBe(1);
  });
});

describe('human-weighted reputation', () => {
  const config = loadConfig({ NETWORK: 'testnet', DEV_FAKE_VERIFIER: '1', ERC8004_AGENT_ID: '42' });
  const A = '0x00000000000000000000000000000000000000a1' as Address;
  const B = '0x00000000000000000000000000000000000000b2' as Address;
  const C = '0x00000000000000000000000000000000000000c3' as Address;
  const D = '0x00000000000000000000000000000000000000d4' as Address;

  it('counts each human once and ignores raters without a fresh Self proof', () => {
    const s = summarize(
      config,
      [
        { rater: A, score: 100 },
        { rater: B, score: 80 }, // same human as A
        { rater: C, score: 40 },
        { rater: D, score: 0 }, // not a Self agent
        { rater: D, score: 500 }, // off scale
      ],
      new Map<Address, bigint | null>([
        [A, 1n],
        [B, 1n],
        [C, 2n],
        [D, null],
      ]),
    );
    expect(s).toMatchObject({
      agentId: '42',
      ratings: 4,
      average: 55,
      humanBacked: { ratings: 3, distinctHumans: 2, averagePerHuman: 65 },
    });
  });
});

describe('stats persistence', () => {
  it('survives a restart when a file is configured', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pg-stats-'));
    try {
      const file = join(dir, 'stats.json');
      const s1 = new GatewayStats(file);
      s1.rejected('NO_HEADERS');
      s1.servedFree();
      s1.sawHuman('k1');
      s1.flush();
      const s2 = new GatewayStats(file);
      expect(s2.snapshot()).toMatchObject({
        requests: { rejectedNoHuman: 1, servedFree: 1 },
        distinctHumansToday: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
