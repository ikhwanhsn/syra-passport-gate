// The demo against a running gateway. Free unless --pay is given.
import { execFileSync } from 'node:child_process';
import { SelfAgent } from '@selfxyz/agent-sdk';
import { privateKeyToAccount } from 'viem/accounts';
import { confirmMainnet, env, fail, need, needKey, networkFromEnv } from './lib/env.js';
import { runStory } from './lib/story.js';

const pay = process.argv.includes('--pay');
const buyUrl = process.argv.find((a) => a.startsWith('--buy='))?.slice('--buy='.length);
const network = networkFromEnv();
const baseUrl = need('GATEWAY_URL').replace(/\/+$/, '');
if (pay || buyUrl) {
  if (env('ALLOW_DEMO_SPEND') !== '1') fail('--pay and --buy spend money and need ALLOW_DEMO_SPEND=1.');
  confirmMainnet(network);
}

const agent = (name: string) => new SelfAgent({ privateKey: needKey(name), network: network.name });
const { failures, receipt } = await runStory({
  baseUrl,
  network,
  agentA: agent('SELF_AGENT_PRIVATE_KEY'),
  agentB: agent('SELF_AGENT_PRIVATE_KEY_2'),
  buyer: pay ? privateKeyToAccount(needKey('BUYER_PRIVATE_KEY')) : undefined,
  maxUsdPerCall: env('BUYER_MAX_USD_PER_CALL') ?? '0.10',
  sessionBudgetUsd: env('BUYER_SESSION_BUDGET_USD') ?? '0.10',
});

if (buyUrl) {
  // Optional: one paid call to a service on buy. UNVERIFIED: flag names, see docs/UNVERIFIED.md.
  if (!/^https:\/\//.test(buyUrl)) fail('--buy needs an https URL.');
  console.log(`\n7. buy curl ${buyUrl}`);
  execFileSync('buy', ['curl', buyUrl, '--max-amount', env('BUYER_MAX_USD_PER_CALL') ?? '0.10'], { stdio: 'inherit' });
}
if (receipt) console.log(`\nSubmit this x402 tx hash: ${receipt.transaction}`);
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll checks passed');
process.exit(failures.length ? 1 : 0);
