import { HTTPFacilitatorClient, type FacilitatorClient } from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import {
  ExpressAdapter,
  paymentMiddlewareFromHTTPServer,
  x402HTTPResourceServer,
  x402ResourceServer,
} from '@x402/express';
import type { RequestHandler } from 'express';
import type { Config, RouteId } from '../config.js';

const DESCRIPTIONS: Record<RouteId, string> = {
  lpPools: 'Meteora LP pools with fee APR, risk band and a traceable heuristic score. Verified humans only.',
  tokenCheck: 'One SAFE / CAUTION / AVOID verdict with reasons for a Solana mint. Verified humans only.',
};

export function createFacilitator(config: Config): FacilitatorClient {
  if (config.paymentsDisabled) return unpayableFacilitator(config);
  return new HTTPFacilitatorClient({
    url: config.network.facilitatorUrl,
    createAuthHeaders: async () => {
      const h = { 'X-API-Key': config.x402ApiKey! };
      return { verify: h, settle: h, supported: h };
    },
  });
}

/** Local development without a seller wallet: shows the 402 price, rejects every payment. */
function unpayableFacilitator(config: Config): FacilitatorClient {
  return {
    getSupported: async () => ({
      kinds: [{ x402Version: 2, scheme: 'exact', network: config.network.caip2 }],
      extensions: [],
      signers: {},
    }),
    verify: async () => ({ isValid: false, invalidReason: 'payments_not_configured' }),
    settle: async () => ({
      success: false,
      errorReason: 'payments_not_configured',
      transaction: '',
      network: config.network.caip2,
    }),
  };
}

export function buildPaymentRoutes(config: Config) {
  const routes: ConstructorParameters<typeof x402HTTPResourceServer>[1] = {};
  for (const [id, r] of Object.entries(config.routes) as [RouteId, (typeof config.routes)[RouteId]][]) {
    routes[`GET ${r.path}`] = {
      // Always an explicit asset object. A bare "$0.05" resolves to whatever the package's default asset is.
      accepts: config.network.assets.map((a) => ({
        scheme: 'exact',
        network: config.network.caip2,
        payTo: config.payTo,
        price: { amount: r.priceBaseUnits.toString(), asset: a.address, extra: { ...a.extra } },
      })),
      description: DESCRIPTIONS[id],
      mimeType: 'application/json',
      unpaidResponseBody: () => ({
        contentType: 'application/json',
        body: {
          error: 'payment_required',
          reason: 'Your human has used today’s free calls. All of their agents share that allowance.',
          priceUsd: r.priceUsd,
          network: config.network.caip2,
          assets: config.network.assets.map((a) => a.symbol),
          payTo: config.payTo,
          fix: 'Pay with an x402 v2 client and send a fresh x-self-agent-* signature on the paid retry. Requirements are in the payment-required header.',
        },
      }),
    };
  }
  return routes;
}

export function createPaywall(
  config: Config,
  facilitator: FacilitatorClient,
  onSettled?: (tx: string, network: string) => void,
  onUnavailable?: () => void,
): RequestHandler {
  const server = new x402ResourceServer(facilitator).register('eip155:*', new ExactEvmScheme());
  server.onAfterSettle(async ({ result }) => {
    if (result.success) onSettled?.(result.transaction, result.network);
  });
  const http = new x402HTTPResourceServer(server, buildPaymentRoutes(config));
  const middleware = paymentMiddlewareFromHTTPServer(http, undefined, undefined, false);
  // We load the facilitator's capabilities ourselves, so an outage is a clean, retryable 503 instead of a 500.
  let ready: Promise<void> | undefined;
  const ensureReady = () =>
    (ready ??= http.initialize().catch((err: unknown) => {
      ready = undefined;
      throw err;
    }));

  return async (req, res, next) => {
    // The x402 middleware calls next() for any route it does not recognise. Here that would be a free paid call.
    const needs = http.requiresPayment({ adapter: new ExpressAdapter(req), path: req.path, method: req.method });
    if (!needs) {
      res.status(500).json({ error: 'paywall_route_mismatch' });
      return;
    }
    try {
      await ensureReady();
    } catch {
      onUnavailable?.();
      res.setHeader('Retry-After', '10');
      res.status(503).json({
        error: 'payments_unavailable',
        reason: 'The Celo x402 facilitator could not be reached. You were not charged.',
      });
      return;
    }
    return middleware(req, res, next);
  };
}
