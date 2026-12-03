import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FileQuotaStore, HumanQuota, humanKey, MemoryQuotaStore } from '../src/gate/quota.js';
import { UpstreamBudgetError, UpstreamError } from '../src/upstream/adapter.js';
import { HUMAN_1, HUMAN_2, LP, newAgent, start } from './helpers.js';

describe('per-human quota over HTTP', () => {
  const [a, b, c] = [newAgent(), newAgent(), newAgent()];
  const agents = [
    { address: a.address, agentId: 1n, nullifier: HUMAN_1 },
    { address: b.address, agentId: 2n, nullifier: HUMAN_1 },
    { address: c.address, agentId: 3n, nullifier: HUMAN_2 },
  ];
  const left = (r: Response) => r.headers.get('x-passport-human-quota-remaining');

  it('two agents of one human share a counter; another human has their own', async () => {
    const h = await start(agents);
    expect(left(await a.fetch(h.url + LP))).toBe('2');
    expect(left(await b.fetch(h.url + LP))).toBe('1');
    expect(left(await a.fetch(h.url + LP))).toBe('0');
    expect((await b.fetch(h.url + LP)).status).toBe(402);
    expect(left(await c.fetch(h.url + LP))).toBe('2');
  });

  it('resets on the next UTC day', async () => {
    let now = new Date('2026-12-05T23:59:00Z');
    const h = await start(agents, { env: { FREE_CALLS_PER_HUMAN: '1' }, deps: { now: () => now } });
    expect((await a.fetch(h.url + LP)).status).toBe(200);
    expect((await a.fetch(h.url + LP)).status).toBe(402);
    now = new Date('2026-12-06T00:00:01Z');
    expect((await a.fetch(h.url + LP)).status).toBe(200);
  });

  it('is not spent when the upstream fails or the query is invalid', async () => {
    const h = await start(agents, { env: { FREE_CALLS_PER_HUMAN: '1' } });
    h.upstream.fail = new UpstreamError('down');
    expect((await a.fetch(h.url + LP)).status).toBe(502);
    h.upstream.fail = new UpstreamBudgetError('cap');
    const budget = await a.fetch(h.url + LP);
    expect(budget.status).toBe(503);
    expect(await budget.json()).toMatchObject({ error: 'upstream_budget_exhausted' });
    h.upstream.fail = undefined;
    expect((await a.fetch(`${h.url}/v1/lp/pools?sort=nope`)).status).toBe(400);
    const ok = await a.fetch(h.url + LP);
    expect([ok.status, left(ok)]).toEqual([200, '0']);
  });

  it('cannot be exceeded by parallel requests from both agents', async () => {
    const h = await start(agents, { env: { FREE_CALLS_PER_HUMAN: '2' } });
    let open!: () => void;
    h.upstream.gate = new Promise((r) => { open = r; });
    const all = Array.from({ length: 8 }, (_, i) => (i % 2 ? a : b).fetch(`${h.url}/v1/lp/pools?limit=${i + 1}`));
    setTimeout(open, 100);
    const codes = (await Promise.all(all)).map((r) => r.status).sort();
    expect(codes).toEqual([200, 200, 402, 402, 402, 402, 402, 402]);
    expect(h.upstream.calls).toBe(2);
  });

  it('never logs the nullifier, its key, or signatures', async () => {
    const h = await start(agents);
    await a.fetch(h.url + LP);
    await fetch(h.url + LP);
    expect(h.logs()).toContain('/v1/lp/pools');
    for (const s of [HUMAN_1.toString(), HUMAN_1.toString(16), humanKey(HUMAN_1, 'test-salt-test-salt'), 'x-self-agent'])
      expect(h.logs()).not.toContain(s);
  });
});

describe('quota units', () => {
  it('key hides the nullifier behind the salt', () => {
    const k = humanKey(HUMAN_1, 'salt-a');
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toContain(HUMAN_1.toString());
    expect(k).not.toBe(humanKey(HUMAN_1, 'salt-b'));
    expect(k).not.toBe(createHash('sha256').update(HUMAN_1.toString()).digest('hex'));
  });

  it('commit and release are idempotent', async () => {
    const q = new HumanQuota(new MemoryQuotaStore(), 2);
    const one = (await q.reserve('k'))!;
    await one.commit(); await one.commit(); one.release();
    expect(await q.remaining('k')).toBe(1);
    const two = (await q.reserve('k'))!;
    two.release(); two.release();
    expect(await q.remaining('k')).toBe(1);
  });

  it('a call that finishes after midnight does not touch the new day', async () => {
    let now = new Date('2026-12-05T23:59:59Z');
    const q = new HumanQuota(new MemoryQuotaStore(), 1, () => now);
    const late = (await q.reserve('k'))!;
    now = new Date('2026-12-06T00:00:01Z');
    const today = (await q.reserve('k'))!;
    await today.commit();
    await late.commit();
    expect(await q.remaining('k')).toBe(0);
    expect(await q.reserve('k')).toBeNull();
  });

  it('file store survives restart, holds no nullifier, and throws on corruption', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'quota-')), 'q.json');
    const key = humanKey(HUMAN_1, 'salt');
    await new FileQuotaStore(path).increment('2026-12-05', key);
    expect(await new FileQuotaStore(path).getUsed('2026-12-05', key)).toBe(1);
    expect(readFileSync(path, 'utf8')).not.toContain(HUMAN_1.toString());
    writeFileSync(path, '{broken');
    expect(() => new FileQuotaStore(path)).toThrow();
  });
});
