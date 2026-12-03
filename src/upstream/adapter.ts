import { z } from 'zod';

export type UpstreamMode = 'fixture' | 'live';

export interface LpPoolsParams {
  sort: 'apr' | 'tvl' | 'volume' | 'fees';
  quote: 'all' | 'sol' | 'usdc';
  minTvl: number;
  limit: number;
}

export interface TokenCheckParams {
  mint: string;
}

// UNVERIFIED beyond the example in each live 402 body (extensions.bazaar.info.output.example), so everything past the
// envelope is optional. See docs/UNVERIFIED.md.
const pool = z.looseObject({
  name: z.string().optional(),
  feeApr: z.number().nullish(),
  tvlUsd: z.number().nullish(),
  riskBand: z.string().nullish(),
});
export const lpPoolsResponse = z.object({
  success: z.literal(true),
  data: z.looseObject({ pools: z.array(pool) }),
});
export const tokenSafetyResponse = z.object({
  success: z.literal(true),
  data: z.looseObject({
    verdict: z.enum(['SAFE', 'CAUTION', 'AVOID']),
    reasons: z.array(z.unknown()),
  }),
});

export type UpstreamPool = z.infer<typeof pool>;
export type LpPoolsData = z.infer<typeof lpPoolsResponse>['data'];
export type TokenSafetyData = z.infer<typeof tokenSafetyResponse>['data'];

export interface UpstreamResult<T> {
  data: T;
  fetchedAt: number;
}

export interface UpstreamAdapter {
  readonly mode: UpstreamMode;
  /** `free` marks calls the caller did not pay for, which draw on a smaller share of the budget. */
  lpPools(params: LpPoolsParams, free?: boolean): Promise<UpstreamResult<LpPoolsData>>;
  tokenCheck(params: TokenCheckParams, free?: boolean): Promise<UpstreamResult<TokenSafetyData>>;
}

/** Upstream answered badly or not at all. Message is safe to show to callers. */
export class UpstreamError extends Error {
  override name = 'UpstreamError';
}

/** A spend cap would be exceeded, so the call was not made. */
export class UpstreamBudgetError extends Error {
  override name = 'UpstreamBudgetError';
}

export function parseUpstream<T>(schema: z.ZodType<T>, body: unknown, route: string): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new UpstreamError(`Unexpected response shape from ${route}`);
  return r.data;
}
