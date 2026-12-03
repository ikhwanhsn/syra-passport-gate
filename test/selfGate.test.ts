import { Signature } from 'ethers';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { codeForSelfError } from '../src/gate/errors.js';
import { selfGate } from '../src/gate/selfGate.js';
import { cachedResolver, type Verifier } from '../src/gate/verifier.js';
import { HUMAN_1, LP, newAgent, start } from './helpers.js';

const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

describe('selfGate with the real SDK verifier and a fake registry', () => {
  const agent = newAgent();
  const known = [{ address: agent.address, agentId: 7n, nullifier: HUMAN_1 }];

  it('serves a verified agent', async () => {
    const h = await start(known);
    const r = await agent.fetch(h.url + LP);
    expect(r.status).toBe(200);
    expect(r.headers.get('x-passport-agent-id')).toBe('7');
    expect(r.headers.get('x-passport-human-quota-remaining')).toBe('2');
  });

  it('403 NO_HEADERS for unsigned requests', async () => {
    const h = await start(known);
    const r = await fetch(h.url + LP);
    expect(r.status).toBe(403);
    expect(await json(r)).toMatchObject({ error: 'agent_not_verified', code: 'NO_HEADERS', docs: expect.stringContaining('self.xyz') });
  });

  it('403 NOT_REGISTERED for a stranger, even if it claims a verified address', async () => {
    const h = await start(known);
    const headers = await newAgent().signRequest('GET', h.url + LP);
    headers['x-self-agent-address'] = agent.address;
    const r = await fetch(h.url + LP, { headers });
    expect(r.status).toBe(403);
    expect((await json(r)).code).toBe('NOT_REGISTERED');
  });

  it('403 PROOF_EXPIRED when the human proof is stale', async () => {
    const h = await start([{ ...known[0]!, fresh: false }]);
    expect((await json(await agent.fetch(h.url + LP))).code).toBe('PROOF_EXPIRED');
  });

  it('403 OTHER when the proof is not from Self', async () => {
    const h = await start([{ ...known[0]!, provider: '0x2222222222222222222222222222222222222222' }]);
    expect((await json(await agent.fetch(h.url + LP))).code).toBe('OTHER');
  });

  it('rejects an identical signed request with REPLAY', async () => {
    const h = await start(known);
    const headers = await agent.signRequest('GET', h.url + LP);
    expect((await fetch(h.url + LP, { headers })).status).toBe(200);
    const again = await fetch(h.url + LP, { headers });
    expect(again.status).toBe(403);
    expect((await json(again)).code).toBe('REPLAY');
  });

  it('rejects re-encoded copies of a used signature', async () => {
    const h = await start(known);
    const headers = await agent.signRequest('GET', h.url + LP);
    expect((await fetch(h.url + LP, { headers })).status).toBe(200);
    const sig = headers['x-self-agent-signature']!;
    const v00 = sig.slice(0, -2) + (sig.endsWith('1b') ? '00' : '01');
    for (const variant of [v00, Signature.from(sig).compactSerialized, '0x' + sig.slice(2).toUpperCase()]) {
      const r = await fetch(h.url + LP, { headers: { ...headers, 'x-self-agent-signature': variant } });
      expect(r.status).toBe(403);
    }
    expect(h.upstream.calls).toBe(1);
  });

  it('rejects a timestamp outside five minutes', async () => {
    const h = await start(known);
    const headers = await agent.signRequest('GET', h.url + LP);
    for (const skew of [-6 * 60_000, 6 * 60_000]) {
      const r = await fetch(h.url + LP, { headers: { ...headers, 'x-self-agent-timestamp': String(Date.now() + skew) } });
      expect((await json(r)).code).toBe('TIMESTAMP');
    }
  });

  it('a signature for one query does not work for another', async () => {
    const h = await start(known);
    const headers = await agent.signRequest('GET', h.url + LP);
    expect((await fetch(`${h.url}/v1/lp/pools?sort=tvl`, { headers })).status).toBe(403);
  });

  it('503 when the chain cannot be read', async () => {
    const h = await start(known, { chainDown: () => true });
    expect((await agent.fetch(h.url + LP)).status).toBe(503);
  });

  it('429 from the per-agent rate limit', async () => {
    const h = await start(known, { perMinute: 1 });
    await agent.fetch(h.url + LP);
    const r = await agent.fetch(h.url + LP + '&minTvl=1');
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
  });

  it('fails closed when the registry returns no nullifier', async () => {
    const h = await start([{ ...known[0]!, nullifier: 0n }]);
    const r = await agent.fetch(h.url + LP);
    expect(r.status).toBe(403);
    expect(h.upstream.calls).toBe(0);
  });
});

describe('selfGate unit', () => {
  async function post(verifier: Verifier, resolve = async () => 1n) {
    const app = express();
    app.post('/x', express.raw({ type: () => true }), selfGate({ verifier, resolveHuman: resolve, quotaSalt: 'salt' }), (_q, r) => {
      r.json({ ok: true });
    });
    const s = app.listen(0);
    await new Promise((r) => s.once('listening', r));
    const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/x?a=1`;
    const body = '{ "b":1,\n "a" : 2 }';
    const r = await newAgent().fetch(url, { method: 'POST', body });
    const out = { status: r.status, body: await json(r), sent: body };
    s.close();
    return out;
  }

  it('passes the exact body bytes and path with query to the verifier', async () => {
    let seen: { body?: string; url?: string } = {};
    const out = await post({ verify: async (i) => { seen = i; return { valid: true, agentId: 1n, agentAddress: '' }; } });
    expect(out.status).toBe(200);
    expect(seen.body).toBe(out.sent);
    expect(seen.url).toBe('/x?a=1');
  });

  it('503 when verify throws, when the provider RPC fails, and when the nullifier read throws', async () => {
    expect((await post({ verify: async () => { throw new Error('rpc'); } })).status).toBe(503);
    expect((await post({ verify: async () => ({ valid: false, agentId: 0n, agentAddress: '', error: 'Unable to verify proof provider — RPC error' }) })).status).toBe(503);
    expect((await post({ verify: async () => ({ valid: true, agentId: 1n, agentAddress: '' }) }, async () => { throw new Error('rpc'); })).status).toBe(503);
  });

  it.each([
    ['Missing agent authentication headers', 'NO_HEADERS'],
    ['Timestamp expired or invalid', 'TIMESTAMP'],
    ['Invalid signature', 'BAD_SIGNATURE'],
    ['Invalid Ed25519 signature', 'BAD_SIGNATURE'],
    ['Missing agent key for Ed25519 verification', 'BAD_SIGNATURE'],
    ['Replay detected', 'REPLAY'],
    ['Agent not verified on-chain', 'NOT_REGISTERED'],
    ["Agent's human proof has expired", 'PROOF_EXPIRED'],
    ['Human has 13 agents (max 1)', 'OTHER'],
    ['Agent was not verified by Self — proof provider mismatch', 'OTHER'],
    [undefined, 'OTHER'],
  ])('%s maps to %s', (error, code) => {
    expect(codeForSelfError(error)).toBe(code);
  });

  it('caches nullifiers but never a zero', async () => {
    let reads = 0;
    const r = cachedResolver(async (id) => { reads++; return id === 1n ? 5n : 0n; }, 60_000);
    await r(1n); await r(1n);
    expect(reads).toBe(1);
    await r(2n); await r(2n);
    expect(reads).toBe(3);
  });
});
