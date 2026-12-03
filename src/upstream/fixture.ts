import type { UpstreamAdapter } from './adapter.js';

/**
 * Offline data shaped like the examples Syra publishes in its live 402 bodies (see fixtures/*.example.json).
 * Names are obviously synthetic and every response is labelled upstream.mode = "fixture".
 */
export function createFixtureAdapter(now: () => number = Date.now): UpstreamAdapter {
  const pools = [
    { name: 'EXAMPLE-SOL', feeApr: 0.42, tvlUsd: 100_000, riskBand: 'medium' },
    { name: 'EXAMPLE-USDC', feeApr: 0.18, tvlUsd: 900_000, riskBand: 'low' },
    { name: 'EXAMPLE2-SOL', feeApr: 1.1, tvlUsd: 12_000, riskBand: 'high' },
  ];
  return {
    mode: 'fixture',
    lpPools: async ({ sort, minTvl, limit, quote }) => ({
      fetchedAt: now(),
      data: {
        pools: pools
          .filter((p) => p.tvlUsd >= minTvl && (quote === 'all' || p.name.toLowerCase().endsWith(quote)))
          .sort((a, b) => (sort === 'tvl' ? b.tvlUsd - a.tvlUsd : b.feeApr - a.feeApr))
          .slice(0, limit),
        note: 'Example data only, not market data.',
      },
    }),
    tokenCheck: async () => ({
      fetchedAt: now(),
      data: {
        verdict: 'CAUTION',
        reasons: [{ code: 'gmgn_caution' }],
        note: 'Example data only, not a real verdict.',
      },
    }),
  };
}
