import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { codeForSelfError, sendNotVerified } from './errors.js';
import { humanKey } from './quota.js';
import type { HumanResolver, Verifier, VerifyOutput } from './verifier.js';

export interface VerifiedAgentContext {
  agentId: string;
  /** HMAC of the nullifier. The nullifier itself never leaves selfGate. */
  humanKey: string;
}

export interface SelfGateDeps {
  verifier: Verifier;
  resolveHuman: HumanResolver;
  quotaSalt: string;
  /** Receives an error class only, never request data. */
  onChainError?: (errorName: string) => void;
}

export function agentOf(res: Response): VerifiedAgentContext {
  const agent = res.locals.agent as VerifiedAgentContext | undefined;
  if (!agent) throw new Error('selfGate did not run before this handler');
  return agent;
}

// The SDK's replay cache is keyed on the signature text, but ethers accepts several encodings of one signature
// (v as 00/01 or 1b/1c, 64-byte compact form). Accepting only the form the SDK emits closes that gap.
const CANONICAL_ECDSA = /^0x[0-9a-f]{128}(1b|1c)$/;
const CANONICAL_ED25519 = /^0x[0-9a-f]{128}$/;
const TIMESTAMP = /^\d{13}$/;

/** Turns away every agent without a fresh, unique human proof, before any price is shown. */
export function selfGate(deps: SelfGateDeps): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const signature = req.header('x-self-agent-signature');
    const timestamp = req.header('x-self-agent-timestamp');
    const keytype = req.header('x-self-agent-keytype');
    const agentKey = req.header('x-self-agent-key');

    if (!signature || !timestamp) {
      // 403 rather than 401: one status and one JSON shape for every "no verified human" outcome.
      sendNotVerified(res, 'NO_HEADERS', 'Missing agent authentication headers');
      return;
    }
    if (!TIMESTAMP.test(timestamp)) {
      sendNotVerified(res, 'TIMESTAMP', 'Timestamp expired or invalid');
      return;
    }
    if (!(keytype === 'ed25519' ? CANONICAL_ED25519 : CANONICAL_ECDSA).test(signature)) {
      sendNotVerified(res, 'BAD_SIGNATURE', 'Invalid signature (not in canonical encoding)');
      return;
    }

    let result: VerifyOutput;
    try {
      result = await deps.verifier.verify({
        signature,
        timestamp,
        method: req.method,
        url: req.originalUrl,
        body: Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '',
        keytype,
        agentKey,
      });
    } catch (err) {
      deps.onChainError?.(err instanceof Error ? err.name : 'unknown');
      sendChainUnavailable(res);
      return;
    }

    if (!result.valid) {
      const reason = result.error ?? 'Verification failed';
      if (result.retryAfterMs !== undefined || reason.startsWith('Rate limit exceeded')) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((result.retryAfterMs ?? 60_000) / 1000))));
        res.status(429).json({ error: 'rate_limited', reason });
      } else if (reason.startsWith('Unable to verify proof provider')) {
        sendChainUnavailable(res);
      } else {
        sendNotVerified(res, codeForSelfError(reason), reason);
      }
      return;
    }

    let nullifier: bigint;
    try {
      nullifier = await deps.resolveHuman(result.agentId);
    } catch (err) {
      deps.onChainError?.(err instanceof Error ? err.name : 'unknown');
      sendChainUnavailable(res);
      return;
    }
    if (nullifier === 0n) {
      // Fail closed. A zero key would merge unrelated humans into one quota.
      sendNotVerified(res, 'OTHER', 'Registry returned no human nullifier for this agent');
      return;
    }

    const agent: VerifiedAgentContext = {
      agentId: result.agentId.toString(),
      humanKey: humanKey(nullifier, deps.quotaSalt),
    };
    res.locals.agent = agent;
    res.setHeader('X-Passport-Agent-Id', agent.agentId);
    next();
  };
}

function sendChainUnavailable(res: Response): void {
  res.setHeader('Retry-After', '5');
  res.status(503).json({
    error: 'verification_unavailable',
    reason: 'The Self registry could not be read. No payment was requested. Try again shortly.',
  });
}
