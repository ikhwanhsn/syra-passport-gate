// Read-only: decodes the ERC-8021 attribution tag on a transaction.  npm run verify:tag -- 0x...
import { verifyTx } from '@celo/attribution-tags';
import { createPublicClient, http } from 'viem';
import { env, fail, networkFromEnv } from './lib/env.js';

const hash = process.argv.slice(2).find((a) => /^0x[0-9a-fA-F]{64}$/.test(a)) as `0x${string}` | undefined;
if (!hash) fail('pass a transaction hash.');
const tag = await verifyTx({ client: createPublicClient({ transport: http(networkFromEnv().rpcUrl) }), hash });
if (!tag) fail('no attribution tag on this transaction (x402 settlements are sent by the facilitator and carry none).');
console.log(`codes: ${tag.codes.join(', ')}`);
const expected = env('ATTRIBUTION_CODE');
if (expected && !tag.codes.includes(expected)) fail('ATTRIBUTION_CODE is not among them.');
