// Read-only checks a judge can run with no keys and no funds.
//   npm run judge                         offline: the real gate, quota and paywall with a simulated registry
//   npm run judge -- https://GATEWAY      also probes the live gateway, the Self registry and the ERC-8004 registry
import { spawnSync } from 'node:child_process';
import { createPublicClient, http } from 'viem';
import { NETWORKS } from '../src/networks.js';

const base = process.argv.slice(2).find((a) => /^https?:\/\//.test(a))?.replace(/\/+$/, '');
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, detail = '') => {
  results.push([name, ok, detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

console.log('== Offline flow (real Self SDK verifier, real x402 server, simulated registry) ==');
const demo = spawnSync('npx', ['tsx', 'scripts/demo-local.ts'], { encoding: 'utf8' });
check('unsigned, stranger, shared allowance, 402, replay', demo.status === 0 && demo.stdout.includes('All checks passed'));

if (base) {
  console.log(`\n== Live gateway ${base} ==`);
  const get = async (path: string, accept = 'application/json') => {
    const r = await fetch(base + path, { headers: { accept }, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    let body: unknown = null;
    try {
      body = JSON.parse(await r.text());
    } catch {
      // not JSON
    }
    return { r, body: body as Record<string, unknown> | null };
  };
  try {
    check('GET /health', (await get('/health')).r.status === 200);
    const info = (await get('/v1/info')).body as Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
    check('runs on Celo mainnet', info?.network === 'eip155:42220', String(info?.network));
    check('payments enabled', info?.paymentsEnabled === true, `payTo ${info?.payTo}`);
    check('serves live data, not examples', info?.upstreamMode === 'live', String(info?.upstreamMode));
    const lp = await get('/v1/lp/pools');
    const text = JSON.stringify(lp.body);
    check('unsigned agent gets 403 before any price', lp.r.status === 403 && !lp.r.headers.get('payment-required') && !text.includes('priceUsd'), `${lp.r.status}`);
    const card = (await get('/agent.json')).body;
    check('ERC-8004 registration file', card?.type === 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1');
    const stats = (await get('/v1/stats')).body as Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
    check('public stats', !!stats?.requests, `paid ${stats?.requests?.servedPaid ?? '?'}, humans ${stats?.distinctHumansAllTime ?? '?'}`);
    const receipts = ((await get('/v1/receipts')).body?.receipts as { tx: string; explorer: string }[] | undefined) ?? [];
    check('at least one settled x402 payment listed', receipts.length > 0, receipts[0]?.explorer ?? 'none yet');

    const net = NETWORKS.mainnet;
    const pub = createPublicClient({ transport: http(net.rpcUrl) });
    if (receipts[0]) {
      const rc = await pub.getTransactionReceipt({ hash: receipts[0].tx as `0x${string}` }).catch(() => null);
      check('latest receipt succeeded on Celo', rc?.status === 'success', receipts[0].tx);
    }
    const selfId = info?.identity?.selfAgentId as string | null | undefined;
    if (selfId) {
      const self = await fetch(`https://agent-api.self.xyz/api/agent/info/42220/${selfId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      check('Self Agent ID on Celo mainnet', !!self, `agent ${selfId}`);
    } else check('Self Agent ID on Celo mainnet', false, 'not set in /v1/info');
    const ercId = info?.identity?.erc8004?.agentId as string | null | undefined;
    if (ercId) {
      const owner = await pub
        .readContract({
          address: net.erc8004Identity,
          abi: [{ type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] }],
          functionName: 'ownerOf',
          args: [BigInt(ercId)],
        })
        .catch(() => null);
      check('ERC-8004 identity exists', !!owner, `agent ${ercId}, owner ${owner}`);
    } else check('ERC-8004 identity exists', false, 'not set in /v1/info');
  } catch (err) {
    check('live gateway reachable', false, err instanceof Error ? err.message : 'unknown');
  }
}

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed.${base ? '' : ' Pass the gateway URL to check the live deployment too.'}`);
process.exit(failed ? 1 : 0);
