import type { UpstreamPool } from '../upstream/adapter.js';

export interface ScoreComponent {
  /** Upstream field this component was computed from. */
  field: 'feeApr' | 'tvlUsd' | 'riskBand';
  /** The value exactly as the upstream returned it, or null if it was absent or unusable. */
  input: number | string | null;
  /** 0 to 1, or null when the input was unusable. */
  normalized: number | null;
  /** Weight actually applied. Unusable components get 0 and the rest are rescaled to sum to 1. */
  weight: number;
  method: string;
}

export interface PoolScore {
  /** 0 to 100, or null when no field was usable. */
  lpScore: number | null;
  scoreInputs: ScoreComponent[];
}

/** Swap point for a different scorer. Implementations must be deterministic for the same pools. */
export interface LpScoreProvider {
  readonly id: string;
  score(pools: UpstreamPool[]): PoolScore[];
}

export const SCORE_LABEL = 'heuristic, not advice';

const WEIGHTS = { feeApr: 0.4, tvlUsd: 0.3, riskBand: 0.3 } as const;
const RISK: Record<string, number> = { low: 1, medium: 0.5, high: 0 };
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const round = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Uses only fields the upstream returned. Fee APR is ranked within the response rather than read as a number, because
 * its unit (fraction or percent) is UNVERIFIED.
 */
export const heuristicScorer: LpScoreProvider = {
  id: 'passport-heuristic-v1',
  score(pools) {
    const aprs = pools.map((p) => p.feeApr).filter(finite);
    return pools.map((p) => {
      const apr = finite(p.feeApr) ? rank(p.feeApr, aprs) : null;
      const tvl = finite(p.tvlUsd) ? clamp((Math.log10(Math.max(p.tvlUsd, 1)) - 3) / 4) : null;
      const band = typeof p.riskBand === 'string' ? (RISK[p.riskBand.toLowerCase()] ?? null) : null;
      const parts = [
        { field: 'feeApr', input: finite(p.feeApr) ? p.feeApr : null, normalized: apr, base: WEIGHTS.feeApr, method: 'rank within this response' },
        { field: 'tvlUsd', input: finite(p.tvlUsd) ? p.tvlUsd : null, normalized: tvl, base: WEIGHTS.tvlUsd, method: 'log10 scale, 1e3 = 0, 1e7 = 1' },
        { field: 'riskBand', input: p.riskBand ?? null, normalized: band, base: WEIGHTS.riskBand, method: 'low 1, medium 0.5, high 0' },
      ] as const;
      const total = parts.reduce((s, c) => s + (c.normalized === null ? 0 : c.base), 0);
      const scoreInputs = parts.map(({ field, input, normalized, base, method }) => ({
        field,
        input,
        normalized: normalized === null ? null : round(normalized),
        weight: normalized === null ? 0 : round(base / total),
        method,
      }));
      const lpScore =
        total === 0
          ? null
          : Math.round((100 * parts.reduce((s, c) => s + (c.normalized ?? 0) * c.base, 0)) / total);
      return { lpScore, scoreInputs };
    });
  },
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Share of the other pools this one beats, ties counting half. A lone pool is neutral. */
function rank(v: number, all: number[]): number {
  if (all.length < 2) return 0.5;
  const below = all.filter((x) => x < v).length;
  const ties = all.filter((x) => x === v).length - 1;
  return (below + ties / 2) / (all.length - 1);
}
