import { describe, expect, it } from 'vitest';
import { heuristicScorer } from '../src/score/lpScore.js';

const pools = [
  { name: 'A', feeApr: 0.42, tvlUsd: 100_000, riskBand: 'medium' },
  { name: 'B', feeApr: 0.18, tvlUsd: 900_000, riskBand: 'low' },
  { name: 'C', feeApr: 1.1, tvlUsd: 12_000, riskBand: 'high' },
];

describe('lpScore', () => {
  it('is deterministic', () => {
    expect(heuristicScorer.score(pools)).toEqual(heuristicScorer.score(pools));
    expect(heuristicScorer.score(pools).map((s) => s.lpScore)).toMatchInlineSnapshot(`
      [
        50,
        52,
        48,
      ]
    `);
  });

  it('every score can be recomputed from its receipt', () => {
    for (const s of heuristicScorer.score(pools)) {
      const sum = s.scoreInputs.reduce((t, c) => t + (c.normalized ?? 0) * c.weight, 0);
      expect(Math.abs(sum * 100 - s.lpScore!)).toBeLessThan(0.6);
      expect(s.scoreInputs.map((c) => c.field)).toEqual(['feeApr', 'tvlUsd', 'riskBand']);
    }
  });

  it('does not depend on whether APR is a fraction or a percent', () => {
    const pct = pools.map((p) => ({ ...p, feeApr: p.feeApr * 100 }));
    expect(heuristicScorer.score(pct).map((s) => s.lpScore)).toEqual(heuristicScorer.score(pools).map((s) => s.lpScore));
  });

  it('never yields NaN and says null when nothing is usable', () => {
    const odd = [
      {}, { feeApr: NaN, tvlUsd: Infinity, riskBand: 'weird' }, { feeApr: null, tvlUsd: 0, riskBand: null },
      { feeApr: -1 }, { riskBand: 'LOW' }, { tvlUsd: 1e30 }, { feeApr: 1 },
    ];
    const out = heuristicScorer.score(odd);
    for (const s of out) {
      if (s.lpScore === null) continue;
      expect(Number.isInteger(s.lpScore) && s.lpScore >= 0 && s.lpScore <= 100).toBe(true);
    }
    expect(out[0]!.lpScore).toBeNull();
    expect(out[1]!.lpScore).toBeNull();
    expect(JSON.stringify(out)).not.toContain('NaN');
    expect(heuristicScorer.score([])).toEqual([]);
  });
});
