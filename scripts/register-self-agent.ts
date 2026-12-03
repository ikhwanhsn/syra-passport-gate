// Registers one Self Agent ID. A human scans a passport in the Self app. Run once per agent:
//   npm run register:self -- --label a      then      npm run register:self -- --label b
// Mainnet needs a real passport. Testnet accepts mock passports only.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { requestRegistration } from '@selfxyz/agent-sdk';
import { confirmMainnet, env, fail, networkFromEnv } from './lib/env.js';

const i = process.argv.indexOf('--label');
const label = i === -1 ? '' : (process.argv[i + 1] ?? '');
if (!/^[a-z0-9-]{1,20}$/.test(label)) fail('pass --label a (or b) to name the key file.');
const network = networkFromEnv();
confirmMainnet(network);
const apiBase = env('SELF_AGENT_API_BASE');
if (apiBase && !apiBase.startsWith('https://')) fail('SELF_AGENT_API_BASE must be https.');

const file = `.self/${network.name}-agent-${label}.key`;
if (existsSync(file)) fail(`${file} already exists and will not be overwritten. Use another label.`);
mkdirSync('.self', { recursive: true, mode: 0o700 });

// wallet-free: no human wallet needed, the agent address owns its own NFT. No optional disclosures are requested.
// https://docs.self.xyz/docs/agent-id/registration-modes/
const session = await requestRegistration({ mode: 'wallet-free', network: network.name, disclosures: {} });
console.log(`Network ${network.name}. Open this QR code and scan it with the Self app:\n\n  ${session.scanUrl}\n`);
for (const line of session.humanInstructions) console.log(`  ${line}`);
console.log(`\nSession expires ${session.expiresAt}. Waiting...`);

const { agentId, agentAddress } = await session.waitForCompletion();
// Export works for 30 minutes after completion, so do it now and write it before anything else can fail.
writeFileSync(file, (await session.exportKey()) + '\n', { mode: 0o600, flag: 'wx' });
console.log(`\nagentId ${agentId}\naddress ${agentAddress}\nkey saved to ${file} (owner-only, gitignored, not printed)`);
console.log(`check  https://agent-api.self.xyz/api/agent/info/${network.chainId}/${agentId}`);
console.log(`Copy the key into SELF_AGENT_PRIVATE_KEY${label === 'b' ? '_2' : ''} in your local .env yourself.`);
