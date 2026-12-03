import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { agentOf } from '../gate/selfGate.js';
import type { FreeCall, HumanQuota } from '../gate/quota.js';
import { UpstreamBudgetError, UpstreamError } from '../upstream/adapter.js';

/** Validates before any free call is spent or any price is quoted. */
export function validateQuery(schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const r = schema.safeParse(req.query);
    if (!r.success) {
      res.status(400).json({
        error: 'invalid_query',
        issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }
    res.locals.query = r.data;
    next();
  };
}

/** Free call if the human has one left, otherwise the x402 paywall. */
export function freeOrPaid(quota: HumanQuota, paywall: RequestHandler): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const free = await quota.reserve(agentOf(res).humanKey);
    if (!free) {
      res.setHeader('X-Passport-Human-Quota-Remaining', '0');
      return paywall(req, res, () => {
        res.locals.billing = { mode: 'paid' };
        next();
      });
    }
    res.locals.freeCall = free;
    res.locals.billing = { mode: 'free' };
    next();
  };
}

export const isFree = (res: Response): boolean => res.locals.freeCall !== undefined;

/** Runs the handler and settles the free call: counted on success, handed back on failure. */
export function serve(work: (res: Response) => Promise<object>): RequestHandler {
  return async (_req, res) => {
    const free = res.locals.freeCall as FreeCall | undefined;
    let body: object;
    try {
      body = await work(res);
    } catch (err) {
      free?.release();
      if (err instanceof UpstreamBudgetError) {
        res.status(503).json({ error: 'upstream_budget_exhausted', reason: 'Spend cap reached. You were not charged.' });
      } else if (err instanceof UpstreamError) {
        res.status(502).json({ error: 'upstream_failed', reason: err.message });
      } else {
        throw err;
      }
      return;
    }
    if (free) {
      await free.commit();
      res.setHeader('X-Passport-Human-Quota-Remaining', String(free.remaining));
    }
    res.json({ ...body, billing: res.locals.billing });
  };
}
