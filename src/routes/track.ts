import type { RequestHandler, Response } from 'express';
import type { Config } from '../config.js';
import type { VerifiedAgentContext } from '../gate/selfGate.js';
import { baseUnitsToUsd } from '../money.js';
import type { GatewayStats } from '../stats.js';

const decode = (raw: unknown): Record<string, unknown> | undefined => {
  if (typeof raw !== 'string' || !raw) return undefined;
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** Counts the outcome of every paid-route request once it has been sent, including the x402 settlement. */
export function track(config: Config, stats: GatewayStats): RequestHandler {
  const symbols = new Map(config.network.assets.map((a) => [a.address.toLowerCase(), a.symbol]));
  return (req, res, next) => {
    res.on('finish', () => {
      const agent = res.locals.agent as VerifiedAgentContext | undefined;
      if (agent) stats.sawHuman(agent.humanKey);
      const status = res.statusCode;
      if (status === 403) return stats.rejected((res.locals.rejectCode as string | undefined) ?? 'OTHER');
      if (status === 429) return stats.rateLimited();
      if (status === 402) return stats.quoted();
      if (status >= 500) return stats.failed();
      if (status !== 200) return;
      const mode = (res.locals.billing as { mode?: string } | undefined)?.mode;
      if (mode === 'free') return stats.servedFree();
      if (mode === 'paid' && agent) recordPaid(res, req.header('payment-signature'), req.path, agent);
    });
    next();
  };

  function recordPaid(res: Response, paymentHeader: string | undefined, path: string, agent: VerifiedAgentContext): void {
    const settled = decode(res.getHeader('payment-response'));
    const tx = settled?.transaction;
    if (!settled || settled.success === false || typeof tx !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(tx)) return;
    const accepted = decode(paymentHeader)?.accepted as { amount?: unknown; asset?: unknown } | undefined;
    const amount = typeof accepted?.amount === 'string' && /^\d+$/.test(accepted.amount) ? BigInt(accepted.amount) : 0n;
    stats.servedPaid(
      {
        tx,
        network: typeof settled.network === 'string' ? settled.network : config.network.caip2,
        explorer: config.network.explorerTx + tx,
        path,
        amountUsd: baseUnitsToUsd(amount),
        asset: symbols.get(String(accepted?.asset ?? '').toLowerCase()) ?? 'unknown',
        payer: typeof settled.payer === 'string' ? settled.payer : null,
        agentId: agent.agentId,
        agentAddress: agent.agentAddress,
        at: new Date().toISOString(),
      },
      Number(amount), // 6-decimal stablecoins: base units are micro-dollars
    );
  }
}
