// One real paid call per Syra route on Base USDC ($0.01 to $0.02 each). Refuses without ALLOW_UPSTREAM_SPEND=1.
import { createLiveAdapter } from '../src/upstream/live.js';
import { UpstreamBudget } from '../src/upstream/budget.js';
import { env, fail, needKey } from './lib/env.js';

if (env('ALLOW_UPSTREAM_SPEND') !== '1') fail('set ALLOW_UPSTREAM_SPEND=1 to make a real paid call.');
const both = process.argv.includes('--both');
const adapter = createLiveAdapter({
  payerKey: needKey('UPSTREAM_PAYER_PRIVATE_KEY'),
  budget: new UpstreamBudget('0.03', '0.05'),
  maxUpstreamUsd: { lpPools: '0.03', tokenCheck: '0.02' },
  onPaid: (r) => console.log(`paid ${r.amount} base units, tx ${r.transaction ?? 'not returned'}`),
});
// Field names and types only, so the schema can be compared with docs/UNVERIFIED.md.
const shape = (v: unknown): unknown =>
  Array.isArray(v) ? (v.length ? [shape(v[0])] : [])
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)]))
  : v === null ? 'null' : typeof v;

const token = await adapter.tokenCheck({ mint: 'So11111111111111111111111111111111111111112' });
console.log('token/safety', JSON.stringify(shape(token.data), null, 2));
if (both) {
  const lp = await adapter.lpPools({ sort: 'apr', quote: 'all', minTvl: 0, limit: 3 });
  console.log('lp-scanner', JSON.stringify(shape(lp.data), null, 2));
  console.log('feeApr sample (check the unit):', lp.data.pools.map((p) => p.feeApr));
} else console.log('Add --both to also probe /defi/lp-scanner ($0.02).');
