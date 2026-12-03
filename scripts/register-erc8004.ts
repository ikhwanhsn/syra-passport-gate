// Registers the canonical ERC-8004 identity. Dry run unless --send and CONFIRM_MAINNET=yes.
// The registering key owns the NFT and becomes the published agent wallet.
import { codeFromRepo, verifyTx, withAttribution } from '@celo/attribution-tags';
import { createPublicClient, createWalletClient, http, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo, celoSepolia } from 'viem/chains';
import { confirmMainnet, env, fail, need, needKey, networkFromEnv } from './lib/env.js';

const ABI = [
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'agentURI', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }] },
  { type: 'function', name: 'setAgentURI', stateMutability: 'nonpayable', inputs: [{ name: 'agentId', type: 'uint256' }, { name: 'newURI', type: 'string' }], outputs: [] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'event', name: 'Registered', inputs: [{ name: 'agentId', type: 'uint256', indexed: true }, { name: 'agentURI', type: 'string' }, { name: 'owner', type: 'address', indexed: true }] },
] as const;

const args = process.argv.slice(2);
const send = args.includes('--send');
const setUriFor = args.find((a) => a.startsWith('--set-uri='))?.slice('--set-uri='.length);
const network = networkFromEnv();
const base = need('PUBLIC_BASE_URL').replace(/\/+$/, '');
if (!base.startsWith('https://')) fail('PUBLIC_BASE_URL must be the deployed https URL.');
const uri = `${base}/agent.json`;
const code = need('ATTRIBUTION_CODE');
if (!/^[a-z0-9_]{1,32}$/.test(code)) fail('ATTRIBUTION_CODE must match [a-z0-9_]{1,32}.');
const repo = env('ATTRIBUTION_REPO');
if (repo && codeFromRepo(repo) !== code)
  fail(`ATTRIBUTION_CODE does not match codeFromRepo("${repo}"). If Loops issued a different code on purpose, unset ATTRIBUTION_REPO.`);

const chain = network.name === 'mainnet' ? celo : celoSepolia;
const account = privateKeyToAccount(needKey('AGENT_PRIVATE_KEY'));
const transport = http(network.rpcUrl);
const pub = createPublicClient({ chain, transport });
const wallet = createWalletClient({ account, chain, transport }).extend(withAttribution(code));

const manifest = await fetch(uri, { redirect: 'error' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
if ((manifest as { type?: string } | null)?.type !== 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1')
  fail(`${uri} does not serve an ERC-8004 registration file. Deploy first.`);

const owned = await pub.readContract({ address: network.erc8004Identity, abi: ABI, functionName: 'balanceOf', args: [account.address] });
const step = setUriFor ? `setAgentURI(${setUriFor}, "${uri}")` : `register("${uri}")`;
console.log(`network   ${network.name}\nregistry  ${network.erc8004Identity}\nfrom      ${account.address}\nowns      ${owned} identity NFT(s)\ncall      ${step}\ntag       ${code}`);
if (!setUriFor && owned > 0n && !args.includes('--force')) fail('this wallet already owns an ERC-8004 identity. Use --force to register another.');

if (!send) {
  if (!setUriFor)
    await pub.simulateContract({ account, address: network.erc8004Identity, abi: ABI, functionName: 'register', args: [uri] });
  console.log('\nDry run only, nothing was sent. Add --send (and CONFIRM_MAINNET=yes on mainnet) to send it.');
  process.exit(0);
}
confirmMainnet(network);

const hash = setUriFor
  ? await wallet.writeContract({ address: network.erc8004Identity, abi: ABI, functionName: 'setAgentURI', args: [BigInt(setUriFor), uri] })
  : await wallet.writeContract({ address: network.erc8004Identity, abi: ABI, functionName: 'register', args: [uri] });
console.log(`\nsent ${hash}\n${network.explorerTx}${hash}`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') fail('transaction reverted.');

const tag = await verifyTx({ client: pub, hash });
console.log(tag?.codes.includes(code) ? `attribution tag confirmed: ${tag.codes.join(', ')}` : 'WARNING: attribution tag NOT found on this transaction');

if (!setUriFor) {
  // The event, not the return value: the latter is wrong if someone else registers first.
  const [event] = parseEventLogs({ abi: ABI, eventName: 'Registered', logs: receipt.logs });
  if (!event) fail('no Registered event in the receipt.');
  const id = event.args.agentId;
  console.log(
    `\nERC-8004 agentId ${id}\nNext:\n  1. Set ERC8004_AGENT_ID=${id} on the server and redeploy, so ${uri} lists the registration.\n  2. Optional: npm run register:erc8004 -- --set-uri=${id} --send (the URI is unchanged, so this only re-announces it).`,
  );
}
