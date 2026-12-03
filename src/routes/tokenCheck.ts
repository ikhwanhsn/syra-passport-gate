import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { TokenCheckParams, UpstreamAdapter } from '../upstream/adapter.js';
import { isFree, serve } from './serve.js';

export const tokenCheckQuery = z.strictObject({
  mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'must be a Solana mint address'),
});

export function tokenCheckHandler(upstream: UpstreamAdapter): RequestHandler {
  return serve(async (res) => {
    const { mint } = res.locals.query as TokenCheckParams;
    const { data, fetchedAt } = await upstream.tokenCheck({ mint }, isFree(res));
    return {
      success: true,
      data: {
        mint,
        verdict: data.verdict,
        reasons: data.reasons,
        checkedAt: new Date(fetchedAt).toISOString(),
        // Age in this gateway's cache. Syra also caches verdicts upstream for up to 10 minutes.
        cacheAgeSec: Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000)),
        note: 'Data and heuristics, not advice.',
      },
      upstream: { mode: upstream.mode, source: 'Syra /token/safety' },
    };
  });
}
