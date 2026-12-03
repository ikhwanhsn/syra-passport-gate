// Runs the real gate, quota and paywall in process, with a simulated Self registry. No keys, no funds, no network.
import type { AddressInfo } from 'node:net';
import { SelfAgent } from '@selfxyz/agent-sdk';
import { pino } from 'pino';
import { generatePrivateKey } from 'viem/accounts';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createFakeRegistryVerifier } from '../src/gate/devVerifier.js';
import { MemoryQuotaStore } from '../src/gate/quota.js';
import { createFacilitator } from '../src/pay/x402.js';
import { createFixtureAdapter } from '../src/upstream/fixture.js';
import { runStory } from './lib/story.js';

const config = loadConfig({ NETWORK: 'testnet', DEV_FAKE_VERIFIER: '1' });
const agentA = new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' });
const agentB = new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' });
const human = 42n << 200n;
const app = buildApp({
  config,
  ...createFakeRegistryVerifier([
    { address: agentA.address, agentId: 101n, nullifier: human },
    { address: agentB.address, agentId: 102n, nullifier: human },
  ]),
  facilitator: createFacilitator(config),
  upstream: createFixtureAdapter(),
  quotaStore: new MemoryQuotaStore(),
  logger: pino({ level: 'silent' }),
});
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
console.log(`Local demo. Simulated Self registry, example data, payments off. ${baseUrl}`);
const { failures } = await runStory({ baseUrl, network: config.network, agentA, agentB, maxUsdPerCall: '0.10', sessionBudgetUsd: '0.10' });
server.close();
server.closeAllConnections();
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll checks passed');
process.exit(failures.length ? 1 : 0);
