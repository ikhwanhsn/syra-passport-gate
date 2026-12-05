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

/**
 * Free call if the human has one left, otherwise the x402 paywall. With a paid cap, a human whose agents have already
 * made that many paid calls today gets 429 before any price, so one runaway agent cannot drain its human's wallet.
 */
export function freeOrPaid(quota: HumanQuota, paywall: RequestHandler, paidCap?: HumanQuota): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const human = agentOf(res).humanKey;
    const free = await quota.reserve(human);
    if (!free) {
      res.setHeader('X-Passport-Human-Quota-Remaining', '0');
      if (paidCap) {
        const slot = await paidCap.reserve(human);
        if (!slot) {
          res.setHeader('Retry-After', String(secondsToUtcMidnight()));
          res.status(429).json({
            error: 'human_daily_cap',
            reason: `This human's agents have made ${paidCap.limit} paid calls today, the most this gateway allows. Nothing was charged.`,
            fix: 'Try again after 00:00 UTC.',
          });
          return;
        }
        res.setHeader('X-Passport-Human-Paid-Calls-Remaining', String(slot.remaining));
        // Counted only when a paid call is served; a 402 quote or a failed call gives the slot back.
        res.on('finish', () => {
          if (res.statusCode === 200 && (res.locals.billing as { mode?: string } | undefined)?.mode === 'paid')
            void slot.commit().catch(() => undefined);
          else slot.release();
        });
        res.on('close', () => {
          if (!res.writableFinished) slot.release(); // client went away before a response
        });
      }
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
    res.json({ ...body, billing: res.locals.billing, passport: passportInfo(res) });
  };
}

function passportInfo(res: Response) {
  const a = agentOf(res);
  return { agentId: a.agentId, proofExpiresAt: a.proofExpiresAt, proofExpiringSoon: a.proofExpiringSoon };
}

function secondsToUtcMidnight(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}
