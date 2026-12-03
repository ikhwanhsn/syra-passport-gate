import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { verifyTypedData } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import { lpPoolsResponse, tokenSafetyResponse, UpstreamBudgetError, UpstreamError } from '../src/upstream/adapter.js';
import { UpstreamBudget } from '../src/upstream/budget.js';
import { withCache } from '../src/upstream/cache.js';
import { createFixtureAdapter } from '../src/upstream/fixture.js';
import { BASE_USDC, createLiveAdapter, selectBaseUsdc } from '../src/upstream/live.js';
import { countingUpstream } from './helpers.js';

const fixture = (n: string) => JSON.parse(readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url), 'utf8'));
const lpParams = { sort: 'apr', quote: 'all', minTvl: 0, limit: 25 } as const;
const MINT = { mint: 'So11111111111111111111111111111111111111112' };

describe('fixtures', () => {
  it('match the examples Syra publishes', async () => {
    expect(lpPoolsResponse.safeParse(fixture('lp-scanner.example')).success).toBe(true);
    expect(tokenSafetyResponse.safeParse(fixture('token-safety.example')).success).toBe(true);
    const f = createFixtureAdapter();
    expect(lpPoolsResponse.safeParse({ success: true, data: (await f.lpPools(lpParams)).data }).success).toBe(true);
    expect(tokenSafetyResponse.safeParse({ success: true, data: (await f.tokenCheck(MINT)).data }).success).toBe(true);
  });
});

describe('cache', () => {
  it('reuses a success for 60 s, keyed by params', async () => {
    let t = 0;
    const { adapter, state } = countingUpstream();
    const c = withCache(adapter, 60_000, () => t);
    await c.lpPools(lpParams); await c.lpPools(lpParams);
    expect(state.calls).toBe(1);
    await c.lpPools({ ...lpParams, limit: 5 });
    expect(state.calls).toBe(2);
    t = 60_001;
    await c.lpPools(lpParams);
    expect(state.calls).toBe(3);
  });

  it('shares one call between concurrent requests and never caches a failure', async () => {
    const { adapter, state } = countingUpstream();
    const c = withCache(adapter);
    await Promise.all([c.tokenCheck(MINT), c.tokenCheck(MINT), c.tokenCheck(MINT)]);
    expect(state.calls).toBe(1);
    state.fail = new UpstreamError('x');
    await expect(c.lpPools(lpParams)).rejects.toThrow();
    state.fail = undefined;
    await expect(c.lpPools(lpParams)).resolves.toBeTruthy();
  });
});

describe('budget', () => {
  it('refuses over the per-call cap, the route cap and the daily budget, and resets by UTC day', () => {
    let now = new Date('2026-12-05T10:00:00Z');
    const b = new UpstreamBudget('0.05', '0.06', () => now);
    expect(() => b.reserve(60_000n, 1_000_000n)).toThrow(UpstreamBudgetError);
    expect(() => b.reserve(30_000n, 20_000n)).toThrow(UpstreamBudgetError);
    b.reserve(40_000n, 50_000n);
    expect(() => b.reserve(40_000n, 50_000n)).toThrow(/Daily/);
    expect(b.spentUsd()).toBe('0.04');
    now = new Date('2026-12-06T00:00:00Z');
    expect(() => b.reserve(40_000n, 50_000n)).not.toThrow();
  });
});

describe('live adapter against a local x402 server', () => {
  const key = generatePrivateKey();

  async function serve(mutate: (pr: Record<string, unknown>) => void = () => {}, paidBody: unknown = fixture('token-safety.example')) {
    const seen: { channel?: string; url?: string; payment?: Record<string, never> }[] = [];
    const s = createServer((req, res) => {
      const sig = req.headers['payment-signature'] as string | undefined;
      seen.push({
        channel: req.headers['x-syra-channel'] as string,
        url: req.url,
        payment: sig && JSON.parse(Buffer.from(sig, 'base64').toString()),
      });
      if (!sig) {
        const pr = fixture('syra-402-token-safety'); // captured from the live API on 3 Dec 2026
        mutate(pr);
        res.writeHead(402, { 'content-type': 'application/json', 'payment-required': Buffer.from(JSON.stringify(pr)).toString('base64') });
        res.end(JSON.stringify(pr));
        return;
      }
      const receipt = { success: true, transaction: '0x' + 'cd'.repeat(32), network: 'eip155:8453' };
      res.writeHead(200, { 'content-type': 'application/json', 'payment-response': Buffer.from(JSON.stringify(receipt)).toString('base64') });
      res.end(JSON.stringify(paidBody));
    });
    s.listen(0);
    await new Promise((r) => s.once('listening', r));
    return { baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen, close: () => { s.close(); s.closeAllConnections(); } };
  }

  const live = (baseUrl: string, budget = new UpstreamBudget('0.05', '2'), paid: unknown[] = []) =>
    createLiveAdapter({ payerKey: key, budget, maxUpstreamUsd: { lpPools: '0.03', tokenCheck: '0.02' }, baseUrl, onPaid: (r) => paid.push(r) });

  it('signs the plain Base USDC offer, not the Gateway batched one listed first', async () => {
    const srv = await serve();
    const paid: unknown[] = [];
    const r = await live(srv.baseUrl, undefined, paid).tokenCheck(MINT);
    srv.close();
    expect(r.data.verdict).toBe('CAUTION');
    expect(srv.seen).toHaveLength(2);
    expect(srv.seen[0]).toMatchObject({ channel: 'sdk', url: `/token/safety?mint=${MINT.mint}` });
    const p = srv.seen[1]!.payment as unknown as { accepted: { extra: { name: string }; amount: string; payTo: string }; payload: { signature: `0x${string}`; authorization: Record<string, string> } };
    expect(p.accepted).toMatchObject({ amount: '10000', extra: { name: 'USD Coin' } });
    expect(p.payload.authorization).toMatchObject({ value: '10000', to: p.accepted.payTo });
    const a = p.payload.authorization;
    const ok = await verifyTypedData({
      address: privateKeyToAccount(key).address,
      domain: { name: 'USD Coin', version: '2', chainId: 8453, verifyingContract: BASE_USDC },
      types: {
        TransferWithAuthorization: [
          { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
          { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
        ],
      },
      primaryType: 'TransferWithAuthorization',
      message: {
        from: a.from as `0x${string}`, to: a.to as `0x${string}`, value: BigInt(a.value!),
        validAfter: BigInt(a.validAfter!), validBefore: BigInt(a.validBefore!), nonce: a.nonce as `0x${string}`,
      },
      signature: p.payload.signature,
    });
    expect(ok).toBe(true);
    expect(paid).toEqual([{ amount: '10000', transaction: '0x' + 'cd'.repeat(32) }]);
  });

  it('never signs an offer above the route cap', async () => {
    const srv = await serve((pr) => { for (const a of pr.accepts as { amount: string }[]) a.amount = '20001'; });
    await expect(live(srv.baseUrl).tokenCheck(MINT)).rejects.toThrow(UpstreamBudgetError);
    srv.close();
    expect(srv.seen).toHaveLength(1);
  });

  it('never signs once the daily budget is used', async () => {
    const srv = await serve();
    const adapter = live(srv.baseUrl, new UpstreamBudget('0.05', '0.01'));
    await adapter.tokenCheck(MINT);
    await expect(adapter.tokenCheck(MINT)).rejects.toThrow(UpstreamBudgetError);
    srv.close();
    expect(srv.seen.filter((s) => s.payment)).toHaveLength(1);
  });

  it('refuses when there is no acceptable offer', async () => {
    const srv = await serve((pr) => { pr.accepts = (pr.accepts as { network: string }[]).filter((a) => a.network !== 'eip155:8453'); });
    await expect(live(srv.baseUrl).tokenCheck(MINT)).rejects.toThrow(UpstreamError);
    srv.close();
    expect(srv.seen).toHaveLength(1);
  });

  it('rejects an unexpected response shape', async () => {
    const srv = await serve(undefined, { success: true, data: { verdict: 'MAYBE' } });
    await expect(live(srv.baseUrl).tokenCheck(MINT)).rejects.toThrow(/shape/);
    srv.close();
  });

  it('selects exactly one offer from each captured 402', () => {
    for (const n of ['syra-402-lp-scanner', 'syra-402-token-safety']) expect(selectBaseUsdc(fixture(n).accepts)).toHaveLength(1);
  });
});
