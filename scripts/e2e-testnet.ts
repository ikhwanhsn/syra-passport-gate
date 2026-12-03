// End to end against a deployed gateway. Opt-in: spends testnet (or, with --network mainnet, real) USDC.
import { SelfAgent } from '@selfxyz/agent-sdk';
import { privateKeyToAccount } from 'viem/accounts';
import { NETWORKS } from '../src/networks.js';
import { confirmMainnet, env, fail, need, needKey } from './lib/env.js';
import { runStory } from './lib/story.js';

const i = process.argv.indexOf('--network');
const name = i === -1 ? 'testnet' : process.argv[i + 1];
if (name !== 'mainnet' && name !== 'testnet') fail('--network must be mainnet or testnet.');
const flag = name === 'mainnet' ? 'ALLOW_MAINNET_E2E' : 'ALLOW_TESTNET_E2E';
if (env(flag) !== '1') fail(`set ${flag}=1 to run this (it makes one real x402 payment on ${name}).`);
const network = NETWORKS[name];
confirmMainnet(network);

const agent = (key: string) => new SelfAgent({ privateKey: needKey(key), network: name });
const agentA = agent('SELF_AGENT_PRIVATE_KEY');
const agentB = agent('SELF_AGENT_PRIVATE_KEY_2');
const [infoA, infoB] = await Promise.all([agentA.getInfo(), agentB.getInfo()]);
console.log(`agent A id ${infoA.agentId} verified ${infoA.isVerified}`);
console.log(`agent B id ${infoB.agentId} verified ${infoB.isVerified}`);
if (!infoA.isVerified || !infoB.isVerified) fail('both agents must be verified on the Self registry.');
if (infoA.nullifier !== infoB.nullifier) fail('agents A and B belong to different humans; the shared quota check needs one human.');

const { failures } = await runStory({
  baseUrl: need('GATEWAY_URL').replace(/\/+$/, ''),
  network,
  agentA,
  agentB,
  buyer: privateKeyToAccount(needKey('BUYER_PRIVATE_KEY')),
  maxUsdPerCall: env('BUYER_MAX_USD_PER_CALL') ?? '0.10',
  sessionBudgetUsd: env('BUYER_SESSION_BUDGET_USD') ?? '0.10',
});
console.log(failures.length ? `\nFAILED: ${failures.join('; ')}` : `\n${name} e2e passed`);
process.exit(failures.length ? 1 : 0);
