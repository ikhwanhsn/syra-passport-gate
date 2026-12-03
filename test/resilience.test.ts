import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { selfGate, type SelfGateDeps } from '../src/gate/selfGate.js';
import { pruneStatusCache } from '../src/gate/verifier.js';
import { UpstreamBudgetError } from '../src/upstream/adapter.js';
import { UpstreamBudget } from '../src/upstream/budget.js';
import { withCache } from '../src/upstream/cache.js';
import { countingUpstream, fakeFacilitator, HUMAN_1, LP, newAgent, start } from './helpers.js';

afterEach(() => vi.useRealTimers());

const ok = { valid: true, agentId: 1n, agentAddress: '' };
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

async function gateServer(deps: Partial<SelfGateDeps>) {
  const app = express();
  const gate = selfGate({ verifier: { verify: async () => ok }, resolveHuman: async () => 1n, quotaSalt: 's', ...deps });
  app.get('/x', gate, (_q, r) => { r.json({}); });
  const s = app.listen(0);
  await new Promise((r) => s.once('listening', r));
  closers.push(() => { s.close(); s.closeAllConnections(); });
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}/x`;
}

describe('outages', () => {
  it('a hanging registry is 503, not a hanging request', async () => {
    const never = () => new Promise<never>(() => {});
    for (const deps of [{ verifier: { verify: never } }, { resolveHuman: never }]) {
      const errors: string[] = [];
      const url = await gateServer({ ...deps, chainTimeoutMs: 30, onChainError: (e) => errors.push(e) });
      expect((await newAgent().fetch(url)).status).toBe(503);
      expect(errors).toEqual(['TimeoutError']);
    }
  });

  it('a facilitator outage is a retryable 503 and recovers by itself', async () => {
    const agent = newAgent();
    const f = fakeFacilitator();
    const supported = f.client.getSupported;
    let down = true;
    f.client.getSupported = async () => { if (down) throw new Error('down'); return supported(); };
    const h = await start([{ address: agent.address, agentId: 1n, nullifier: HUMAN_1 }], {
      env: { FREE_CALLS_PER_HUMAN: '1' }, deps: { facilitator: f.client },
    });
    expect((await agent.fetch(h.url + LP)).status).toBe(200); // free calls do not need the facilitator
    const r = await agent.fetch(h.url + LP);
    expect([r.status, r.headers.get('retry-after')]).toEqual([503, '10']);
    expect(await r.json()).toMatchObject({ error: 'payments_unavailable' });
    down = false;
    expect((await agent.fetch(h.url + LP)).status).toBe(402);
  });
});

describe('replay hardening', () => {
  it('our own guard rejects a reused signature even if the SDK cache forgot it', async () => {
    const url = await gateServer({});
    const headers = await newAgent().signRequest('GET', url);
    expect((await fetch(url, { headers })).status).toBe(200);
    const again = await fetch(url, { headers });
    expect(await again.json()).toMatchObject({ code: 'REPLAY' });
  });

  it('signatures made before a restart are refused', async () => {
    const headers = await newAgent().signRequest('GET', '/x');
    await new Promise((r) => setTimeout(r, 5));
    const url = await gateServer({});
    expect(await (await fetch(url, { headers })).json()).toMatchObject({ code: 'TIMESTAMP' });
  });

  it('prunes the SDK status cache and fails loudly if the SDK changes', () => {
    vi.useFakeTimers();
    const cache = new Map([['old', { expiresAt: Date.now() + 1 }], ['live', { expiresAt: Date.now() + 1e9 }]]);
    pruneStatusCache({ cache }, 1_000);
    vi.advanceTimersByTime(1_001);
    expect([...cache.keys()]).toEqual(['live']);
    expect(() => pruneStatusCache({})).toThrow(/internals changed/);
  });
});

describe('free calls cannot starve paying agents', () => {
  it('caps free spend at half the daily budget', () => {
    const b = new UpstreamBudget('0.05', '0.08');
    b.reserve(20_000n, 30_000n, true);
    b.reserve(20_000n, 30_000n, true);
    expect(() => b.reserve(20_000n, 30_000n, true)).toThrow(/free calls/);
    b.reserve(20_000n, 30_000n);
    b.reserve(20_000n, 30_000n);
    expect(() => b.reserve(1n, 30_000n)).toThrow(UpstreamBudgetError);
  });

  it('a paid call does not inherit a concurrent free call’s refusal', async () => {
    const { adapter } = countingUpstream();
    const inner = adapter.tokenCheck;
    adapter.tokenCheck = async (p, free) => {
      await new Promise((r) => setTimeout(r, 5));
      if (free) throw new UpstreamBudgetError('free');
      return inner(p);
    };
    const c = withCache(adapter);
    const p = { mint: 'x' };
    const [free, paid] = await Promise.allSettled([c.tokenCheck(p, true), c.tokenCheck(p, false)]);
    expect([free.status, paid.status]).toEqual(['rejected', 'fulfilled']);
    await expect(c.tokenCheck(p, true)).resolves.toBeTruthy(); // and free callers share the cached result
  });
});

it('paid responses are never cacheable or 304, and / leads to info', async () => {
  const agent = newAgent();
  const h = await start([{ address: agent.address, agentId: 1n, nullifier: HUMAN_1 }]);
  const r = await agent.fetch(h.url + LP);
  expect(r.headers.get('etag')).toBeNull();
  expect(r.headers.get('cache-control')).toContain('no-store');
  expect((await (await fetch(h.url + '/')).json()).service).toBe('Syra Passport Gate');
});
