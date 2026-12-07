import type { FacilitatorClient } from '@x402/core/server';
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { Logger } from 'pino';
import type { Config } from './config.js';
import { HumanQuota, MemoryQuotaStore, type QuotaStore } from './gate/quota.js';
import { selfGate } from './gate/selfGate.js';
import type { HumanResolver, Verifier } from './gate/verifier.js';
import { ipRateLimit } from './ipLimit.js';
import { createPaywall } from './pay/x402.js';
import { agentJsonHandler } from './routes/agentJson.js';
import { infoHandler } from './routes/info.js';
import { landingHandler } from './routes/landing.js';
import { lpPoolsHandler, lpPoolsQuery } from './routes/lpPools.js';
import { freeOrPaid, validateQuery } from './routes/serve.js';
import { feedbackHandler, receiptsHandler, reputationHandler, statsHandler } from './routes/public.js';
import { tokenCheckHandler, tokenCheckQuery } from './routes/tokenCheck.js';
import { track } from './routes/track.js';
import type { ReputationReader } from './reputation.js';
import type { ChainReceipts } from './chainReceipts.js';
import { GatewayStats } from './stats.js';
import { heuristicScorer, type LpScoreProvider } from './score/lpScore.js';
import type { UpstreamAdapter } from './upstream/adapter.js';

export interface AppDeps {
  config: Config;
  verifier: Verifier;
  resolveHuman: HumanResolver;
  facilitator: FacilitatorClient;
  upstream: UpstreamAdapter;
  quotaStore: QuotaStore;
  /** Counts paid calls per human per day for the spend cap. Defaults to memory. */
  paidCapStore?: QuotaStore;
  stats?: GatewayStats;
  /** Settled payments read from Celo, so /v1/receipts survives restarts. */
  chainReceipts?: ChainReceipts;
  reputation?: ReputationReader;
  logger: Logger;
  scorer?: LpScoreProvider;
  now?: () => Date;
}

export function buildApp(deps: AppDeps): Express {
  const { config, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  // Exactly one spelling of each paid path, so nothing can match a route but miss its price.
  app.enable('strict routing');
  app.enable('case sensitive routing');
  app.set('trust proxy', 1);
  app.disable('etag'); // a 304 would hide the body of a paid call

  app.use((req, res, next) => {
    const start = Date.now();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.on('finish', () => {
      // Allowlist of fields. No headers, query, body, keys or nullifiers are ever logged.
      logger.info({ method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start }, 'request');
    });
    next();
  });

  app.get('/', landingHandler(config));
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/v1/info', infoHandler(config));
  app.get('/agent.json', agentJsonHandler(config));

  const stats = deps.stats ?? new GatewayStats();
  app.get('/v1/stats', statsHandler(config, stats, deps.chainReceipts));
  app.get('/v1/receipts', receiptsHandler(stats, deps.chainReceipts));
  app.get('/v1/reputation', reputationHandler(config, deps.reputation));
  app.get(['/v1/feedback/:tx', '/v1/feedback/:tx/file.json'], feedbackHandler(config, stats));

  const quota = new HumanQuota(deps.quotaStore, config.freeCallsPerHuman, deps.now);
  const paidCap = config.maxPaidCallsPerHuman
    ? new HumanQuota(deps.paidCapStore ?? new MemoryQuotaStore(), config.maxPaidCallsPerHuman, deps.now)
    : undefined;
  const paywall = createPaywall(config, deps.facilitator, (tx, network) => logger.info({ tx, network }, 'x402 settled'), () => logger.warn('facilitator unavailable'));
  const gate = selfGate({
    verifier: deps.verifier,
    resolveHuman: deps.resolveHuman,
    quotaSalt: config.quotaSalt,
    requireOfac: config.requireOfac,
    onChainError: (errorName) => logger.warn({ errorName }, 'Self registry read failed'),
  });

  // Order matters: verified human, then valid input, then free call or price, then data.
  const paid = (path: string, query: Parameters<typeof validateQuery>[0], handler: RequestHandler) => {
    app.all(
      path,
      ipRateLimit(config.ipRateLimitPerMinute),
      getOnly,
      track(config, stats),
      // The signature covers the exact bytes, so keep them raw. Compressed bodies are refused, not inflated.
      express.raw({ type: () => true, limit: '16kb', inflate: false }),
      gate,
      validateQuery(query),
      freeOrPaid(quota, paywall, paidCap),
      handler,
    );
  };
  paid(config.routes.lpPools.path, lpPoolsQuery, lpPoolsHandler(deps.upstream, deps.scorer ?? heuristicScorer));
  paid(config.routes.tokenCheck.path, tokenCheckQuery, tokenCheckHandler(deps.upstream));

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found', see: '/v1/info' });
  });
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    const status = (err as { status?: number } | null)?.status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: 'bad_request' });
      return;
    }
    logger.error({ errorName: err instanceof Error ? err.name : 'unknown' }, 'unhandled error');
    res.status(500).json({ error: 'internal_error' });
  });
  return app;
}

/** Express routes HEAD to GET handlers, and the paywall only prices GET. */
const getOnly: RequestHandler = (req, res, next) => {
  if (req.method === 'GET') return next();
  res.setHeader('Allow', 'GET');
  res.status(405).json({ error: 'method_not_allowed' });
};
