import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import type { FacilitatorClient } from '@x402/core/server';
import { SelfAgent } from '@selfxyz/agent-sdk';
import { pino } from 'pino';
import { generatePrivateKey } from 'viem/accounts';
import { afterEach } from 'vitest';
import { buildApp, type AppDeps } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createFakeRegistryVerifier, type FakeAgent } from '../src/gate/devVerifier.js';
import { MemoryQuotaStore } from '../src/gate/quota.js';
import { createFixtureAdapter } from '../src/upstream/fixture.js';
import type { UpstreamAdapter } from '../src/upstream/adapter.js';

export const PAY_TO = '0x1111111111111111111111111111111111111111';
export const LP = '/v1/lp/pools?sort=apr&limit=2';
export const HUMAN_1 = 987654321987654321n << 100n;
export const HUMAN_2 = 123456789123456789n << 100n;

export const newAgent = () => new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' });

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

export function fakeFacilitator() {
  const calls = { verify: [] as unknown[], settle: [] as unknown[] };
  const client: FacilitatorClient = {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:11142220' }], extensions: [], signers: {} }),
    verify: async (_p, r) => {
      calls.verify.push(r);
      return { isValid: true, payer: PAY_TO };
    },
    settle: async (_p, r) => {
      calls.settle.push(r);
      return { success: true, transaction: '0x' + 'ab'.repeat(32), network: 'eip155:11142220', payer: PAY_TO };
    },
  };
  return { client, calls };
}

export function countingUpstream(inner: UpstreamAdapter = createFixtureAdapter()) {
  const state = { calls: 0, fail: undefined as Error | undefined, gate: undefined as Promise<void> | undefined };
  const wrap = <P, R>(f: (p: P) => Promise<R>) => async (p: P) => {
    state.calls++;
    await state.gate;
    if (state.fail) throw state.fail;
    return f(p);
  };
  const adapter: UpstreamAdapter = { mode: 'fixture', lpPools: wrap(inner.lpPools), tokenCheck: wrap(inner.tokenCheck) };
  return { adapter, state };
}

export interface Harness {
  url: string;
  logs: () => string;
  facilitator: ReturnType<typeof fakeFacilitator>['calls'];
  upstream: ReturnType<typeof countingUpstream>['state'];
  store: MemoryQuotaStore;
}

export async function start(
  agents: FakeAgent[],
  opts: { env?: Record<string, string>; deps?: Partial<AppDeps>; perMinute?: number; chainDown?: () => boolean; requireOfac?: boolean } = {},
): Promise<Harness> {
  const config = loadConfig({
    NETWORK: 'testnet',
    SELLER_PAY_TO: PAY_TO,
    X402_API_KEY: 'test',
    QUOTA_SALT: 'test-salt-test-salt',
    ...opts.env,
  });
  let logs = '';
  const sink = new Writable({ write: (c, _e, cb) => { logs += String(c); cb(); } });
  const f = fakeFacilitator();
  const u = countingUpstream();
  const store = new MemoryQuotaStore();
  const app = buildApp({
    config,
    ...createFakeRegistryVerifier(agents, { perMinute: opts.perMinute, chainDown: opts.chainDown, requireOfac: opts.requireOfac }),
    facilitator: f.client,
    upstream: u.adapter,
    quotaStore: store,
    logger: pino({ level: 'trace' }, sink),
    ...opts.deps,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  cleanups.push(() => { server.close(); server.closeAllConnections(); });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    logs: () => logs,
    facilitator: f.calls,
    upstream: u.state,
    store,
  };
}
