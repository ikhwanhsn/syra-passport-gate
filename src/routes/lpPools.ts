import type { RequestHandler } from 'express';
import { z } from 'zod';
import { SCORE_LABEL, type LpScoreProvider } from '../score/lpScore.js';
import type { LpPoolsParams, UpstreamAdapter } from '../upstream/adapter.js';
import { isFree, serve } from './serve.js';

const numeric = z.string().regex(/^\d+(\.\d+)?$/, 'must be a non-negative number').transform(Number);

export const lpPoolsQuery = z.strictObject({
  sort: z.enum(['apr', 'tvl', 'volume', 'fees']).default('apr'),
  quote: z.enum(['all', 'sol', 'usdc']).default('all'),
  minTvl: numeric.pipe(z.number().finite().max(1e12)).default(0),
  limit: numeric.pipe(z.number().int().min(1).max(100)).default(25),
});

export function lpPoolsHandler(upstream: UpstreamAdapter, scorer: LpScoreProvider): RequestHandler {
  return serve(async (res) => {
    const { data, fetchedAt } = await upstream.lpPools(res.locals.query as LpPoolsParams, isFree(res));
    const { pools, ...rest } = data;
    const scores = scorer.score(pools);
    return {
      success: true,
      data: {
        ...rest,
        pools: pools.map((p, i) => ({ ...p, lpScore: scores[i]!.lpScore, scoreInputs: scores[i]!.scoreInputs })),
      },
      scoring: { provider: scorer.id, label: SCORE_LABEL },
      upstream: { mode: upstream.mode, source: 'Syra /defi/lp-scanner', fetchedAt: new Date(fetchedAt).toISOString() },
    };
  });
}
