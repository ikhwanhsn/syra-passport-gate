// Rates this gateway on the ERC-8004 Reputation Registry for one paid call, with the x402 payment as proof.
// Run by the BUYER (the Self agent that paid), never by the gateway owner: the registry refuses owner self-ratings.
// Dry run unless --send (and CONFIRM_MAINNET=yes on mainnet).
//   npm run feedback -- --tx=0x... --value=90 [--send]
import { verifyTx, withAttribution } from '@celo/attribution-tags';
import { createPublicClient, createWalletClient, http, keccak256, stringToBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo, celoSepolia } from 'viem/chains';
import { REPUTATION_ABI } from '../src/reputation.js';
import { confirmMainnet, env, fail, need, needKey, networkFromEnv } from './lib/env.js';

const args = process.argv.slice(2);
const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const tx = arg('tx');
const value = Number(arg('value'));
if (!tx || !/^0x[0-9a-fA-F]{64}$/.test(tx)) fail('pass --tx=<settlement tx hash from the paid call>.');
if (!Number.isInteger(value) || value < 0 || value > 100) fail('pass --value=<integer 0-100>.');

const network = networkFromEnv();
const gateway = need('GATEWAY_URL').replace(/\/+$/, '');
const account = privateKeyToAccount(needKey('SELF_AGENT_PRIVATE_KEY'));
const code = env('ATTRIBUTION_CODE');

const res = await fetch(`${gateway}/v1/feedback/${tx}?value=${value}`, { redirect: 'error' });
if (!res.ok) fail(`gateway answered ${res.status}: ${await res.text()}`);
const plan = (await res.json()) as {
  registry: string;
  sendFrom: string;
  call: { args: { agentId: string; value: number; valueDecimals: number; tag1: string; tag2: string; endpoint: string; feedbackURI: string; feedbackHash: `0x${string}` } };
};
const [, chainId, registry] = plan.registry.split(':');
if (Number(chainId) !== network.chainId || registry?.toLowerCase() !== network.erc8004Reputation.toLowerCase())
  fail(`gateway points at ${plan.registry}, expected eip155:${network.chainId}:${network.erc8004Reputation}.`);
if (plan.sendFrom.toLowerCase() !== account.address.toLowerCase())
  fail(`this paid call was made by ${plan.sendFrom}; SELF_AGENT_PRIVATE_KEY is ${account.address}.`);

// Check the file the URI serves really hashes to feedbackHash before putting the hash on-chain.
const file = await fetch(plan.call.args.feedbackURI, { redirect: 'error' }).then((r) => r.text());
if (keccak256(stringToBytes(file)) !== plan.call.args.feedbackHash) fail('feedback file does not match feedbackHash.');

const a = plan.call.args;
const callArgs = [BigInt(a.agentId), BigInt(a.value), a.valueDecimals, a.tag1, a.tag2, a.endpoint, a.feedbackURI, a.feedbackHash] as const;
const chain = network.name === 'mainnet' ? celo : celoSepolia;
const transport = http(network.rpcUrl);
const pub = createPublicClient({ chain, transport });
console.log(`network   ${network.name}\nregistry  ${network.erc8004Reputation}\nfrom      ${account.address}\nrate      agent ${a.agentId}: ${a.value}/100 (${a.tag1}, ${a.tag2})\nproof     ${tx}\ntag       ${code ?? 'none (set ATTRIBUTION_CODE to have it counted)'}`);

await pub.simulateContract({ account, address: network.erc8004Reputation, abi: REPUTATION_ABI, functionName: 'giveFeedback', args: callArgs });
if (!args.includes('--send')) {
  console.log('\nDry run only, nothing was sent. Add --send (and CONFIRM_MAINNET=yes on mainnet) to send it.');
  process.exit(0);
}
confirmMainnet(network);

const base = createWalletClient({ account, chain, transport });
const wallet = code ? base.extend(withAttribution(code)) : base;
const hash = await wallet.writeContract({ address: network.erc8004Reputation, abi: REPUTATION_ABI, functionName: 'giveFeedback', args: callArgs });
console.log(`\nsent ${hash}\n${network.explorerTx}${hash}`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') fail('transaction reverted.');
if (code) {
  const tag = await verifyTx({ client: pub, hash });
  console.log(tag?.codes.includes(code) ? `attribution tag confirmed: ${tag.codes.join(', ')}` : 'WARNING: attribution tag NOT found on this transaction');
}
console.log(`\nDone. ${gateway}/v1/reputation updates within 5 minutes.`);
