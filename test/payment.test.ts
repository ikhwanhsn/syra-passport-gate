import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import { PassportClient, preferCovered, selfSignedFetch, SpendTracker, type BuyerOptions } from '../src/client/passportClient.js';
import { NETWORKS } from '../src/networks.js';
import { UpstreamError } from '../src/upstream/adapter.js';
import { HUMAN_1, LP, newAgent, PAY_TO, start } from './helpers.js';

const net = NETWORKS.testnet;
const usdc = net.assets[0]!;
const decode = (h: string | null) => JSON.parse(Buffer.from(h!, 'base64').toString('utf8'));
const buyer = (over: Partial<BuyerOptions> = {}): BuyerOptions => ({
  account: privateKeyToAccount(generatePrivateKey()),
  network: net,
  maxUsdPerCall: '0.10',
  sessionBudgetUsd: '0.10',
  balanceOf: async () => 0n,
  ...over,
});

describe('payment pipeline', () => {
  const agent = newAgent();
  const agents = [{ address: agent.address, agentId: 1n, nullifier: HUMAN_1 }];
  const noFree = { env: { FREE_CALLS_PER_HUMAN: '0' } };

  it('free quota serves without touching the facilitator', async () => {
    const h = await start(agents);
    expect((await agent.fetch(h.url + LP)).status).toBe(200);
    expect(h.facilitator).toEqual({ verify: [], settle: [] });
  });

  it('402 carries an explicit asset, the Celo network and payTo', async () => {
    const h = await start(agents, noFree);
    const r = await agent.fetch(h.url + LP);
    expect(r.status).toBe(402);
    expect(decode(r.headers.get('payment-required')).accepts).toEqual([
      expect.objectContaining({
        scheme: 'exact',
        network: 'eip155:11142220',
        amount: '50000',
        asset: usdc.address,
        payTo: PAY_TO,
        extra: expect.objectContaining({ name: 'USDC', version: '2' }),
      }),
    ]);
    expect(await r.json()).toMatchObject({ error: 'payment_required', priceUsd: '0.05', payTo: PAY_TO });
    expect(h.upstream.calls).toBe(0);
  });

  it('unverified agents get 403 and no trace of a price', async () => {
    const h = await start(agents, noFree);
    for (const r of [await fetch(h.url + LP), await newAgent().fetch(h.url + LP)]) {
      expect(r.status).toBe(403);
      expect(r.headers.get('payment-required')).toBeNull();
      const text = await r.text();
      for (const leak of [PAY_TO, usdc.address, '50000', '0.05', 'accepts']) expect(text).not.toContain(leak);
    }
  });

  it('an unverified agent cannot buy its way in with a payment header', async () => {
    const h = await start(agents, noFree);
    const r = await fetch(h.url + LP, { headers: { 'payment-signature': 'e30=' } });
    expect(r.status).toBe(403);
    expect(h.facilitator.verify).toHaveLength(0);
  });

  it('pays with a freshly signed retry and returns the settlement tx', async () => {
    const h = await start(agents, noFree);
    const c = new PassportClient(h.url, agent, buyer());
    const r = await c.getPaying(LP);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, billing: { mode: 'paid' } });
    expect(r.receipt).toMatchObject({ transaction: '0x' + 'ab'.repeat(32), amountUsd: '0.05' });
    expect(c.spentUsd).toBe('0.05');
    expect(h.facilitator.settle).toEqual([expect.objectContaining({ amount: '50000', payTo: PAY_TO, asset: usdc.address })]);
    expect(h.logs()).toContain('ab'.repeat(32));
  });

  it('a paid retry that reuses the first signature is rejected with REPLAY and not settled', async () => {
    const h = await start(agents, noFree);
    const headers = await agent.signRequest('GET', h.url + LP);
    const stale: typeof fetch = (i, init) => {
      const req = new Request(i, init);
      for (const [k, v] of Object.entries(headers)) req.headers.set(k, v);
      return fetch(req);
    };
    const { ExactEvmScheme } = await import('@x402/evm/exact/client');
    const client = new x402Client();
    client.setSpendControls({ allowedAssets: [{ network: net.caip2, asset: usdc.address, maxAmountPerPayment: '100000' }] });
    client.register(net.caip2, new ExactEvmScheme(privateKeyToAccount(generatePrivateKey())));
    const r = await wrapFetchWithPayment(stale, client)(h.url + LP);
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'REPLAY' });
    expect(h.facilitator.settle).toHaveLength(0);
  });

  it('SelfAgent.fetch cannot take the Request object x402 passes, hence the adapter', async () => {
    await expect(agent.fetch(new Request('http://127.0.0.1:1/x') as unknown as string)).rejects.toThrow();
  });

  it('does not settle when the upstream fails', async () => {
    const h = await start(agents, noFree);
    h.upstream.fail = new UpstreamError('down');
    const c = new PassportClient(h.url, agent, buyer());
    const r = await c.getPaying(LP);
    expect(r.status).toBe(502);
    expect(h.facilitator.verify).toHaveLength(1);
    expect(h.facilitator.settle).toHaveLength(0);
    expect(c.spentUsd).toBe('0');
  });

  it('buyer caps stop a payment before signing', async () => {
    const h = await start(agents, noFree);
    await expect(new PassportClient(h.url, agent, buyer({ maxUsdPerCall: '0.01' })).getPaying(LP)).rejects.toThrow();
    const c = new PassportClient(h.url, agent, buyer({ sessionBudgetUsd: '0.06' }));
    expect((await c.getPaying(LP)).status).toBe(200);
    await expect(c.getPaying(LP + '&minTvl=1')).rejects.toThrow(/session budget/);
    expect(h.facilitator.settle).toHaveLength(1);
  });

  it('other spellings and methods of a paid path are never free', async () => {
    const h = await start(agents, noFree);
    for (const p of ['/v1/lp/pools/', '/V1/lp/pools', '/v1//lp/pools', '/v1/lp%2Fpools', '/v1/lp/%70ools'])
      expect((await agent.fetch(h.url + p)).status, p).not.toBe(200);
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE'])
      expect((await agent.fetch(h.url + LP, { method })).status, method).toBe(405);
    expect(h.upstream.calls).toBe(0);
  });

  it('signs exactly one request per attempt and keeps the query', async () => {
    const seen: string[] = [];
    const f = selfSignedFetch({ fetch: async (url, init) => { seen.push(url + ' ' + init?.method); return new Response('ok'); } });
    await f(new Request('http://h/v1/lp/pools?sort=apr&limit=2'));
    expect(seen).toEqual(['http://h/v1/lp/pools?sort=apr&limit=2 GET']);
  });

  it('spend tracker releases refused payments', () => {
    const t = new SpendTracker('0.05');
    expect(t.tryReserve(50_000n)).toBe(true);
    expect(t.tryReserve(1n)).toBe(false);
    t.settle(50_000n, false);
    expect(t.tryReserve(50_000n)).toBe(true);
  });
});

describe('free endpoints', () => {
  it('info, health and agent.json need no identity', async () => {
    const h = await start([], { env: { ERC8004_AGENT_ID: '12', SELF_AGENT_ID: '34', PUBLIC_BASE_URL: 'https://gate.example/' } });
    expect(await (await fetch(h.url + '/health')).json()).toEqual({ ok: true });
    const info = await (await fetch(h.url + '/v1/info')).json();
    expect(info).toMatchObject({ tagline: 'Machine Money for Agents', network: 'eip155:11142220', payTo: PAY_TO });
    expect(JSON.stringify(info)).not.toContain('test-salt');
    const card = await (await fetch(h.url + '/agent.json')).json();
    expect(card).toMatchObject({
      type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
      x402Support: true,
      active: true,
      services: [{ name: 'web', endpoint: 'https://gate.example/v1/info' }],
    });
    expect(card.registrations).toEqual([
      { agentId: 12, agentRegistry: `eip155:11142220:${net.erc8004Identity}` },
      { agentId: 34, agentRegistry: `eip155:11142220:${net.selfRegistry}` },
    ]);
  });

  it('token check returns a verdict with its age', async () => {
    const agent = newAgent();
    const h = await start([{ address: agent.address, agentId: 1n, nullifier: HUMAN_1 }]);
    const r = await agent.fetch(h.url + '/v1/token/check?mint=So11111111111111111111111111111111111111112');
    expect((await r.json()).data).toMatchObject({ verdict: 'CAUTION', reasons: [{ code: 'gmgn_caution' }], cacheAgeSec: 0 });
    expect((await agent.fetch(h.url + '/v1/token/check?mint=0xnope')).status).toBe(400);
  });

  it('limits requests per IP before the gate', async () => {
    const h = await start([], { env: { IP_RATE_LIMIT_PER_MINUTE: '2' } });
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await fetch(h.url + LP)).status);
    expect(codes).toEqual([403, 403, 429]);
  });

  it('prefers an offer the buyer can cover, so a USD₮-only wallet does not sign for USDC', () => {
    const offers = [
      { asset: '0xUSDC', amount: '50000' },
      { asset: '0xUSDT', amount: '50000' },
    ];
    expect(preferCovered(offers, new Map([['0xusdc', 0n], ['0xusdt', 73261n]]))).toEqual([offers[1]]);
    expect(preferCovered(offers, new Map([['0xusdc', 60000n], ['0xusdt', 73261n]]))).toEqual(offers);
    expect(preferCovered(offers, new Map())).toEqual(offers);
    expect(preferCovered(offers, new Map([['0xusdc', 1n], ['0xusdt', 2n]]))).toEqual(offers);
  });
});
