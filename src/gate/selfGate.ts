import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { codeForSelfError, sendNotVerified } from './errors.js';
import { humanKey } from './quota.js';
import type { HumanResolver, Verifier, VerifyOutput } from './verifier.js';

export interface VerifiedAgentContext {
  agentId: string;
  /** HMAC of the nullifier. The nullifier itself never leaves selfGate. */
  humanKey: string;
  /** The key that signed the request. Public: it is the agent's address on the Self registry. */
  agentAddress: string;
  proofExpiresAt: string | null;
  proofExpiringSoon: boolean;
}

export interface SelfGateDeps {
  verifier: Verifier;
  resolveHuman: HumanResolver;
  quotaSalt: string;
  /** Refuse agents whose human has not passed Self OFAC screening. The SDK skips this check when it cannot read
   * credentials, so the gate fails closed on top of it. */
  requireOfac?: boolean;
  /** Receives an error class only, never request data. */
  onChainError?: (errorName: string) => void;
  /** Registry reads slower than this are answered with 503. The SDK's RPC client can otherwise hang for minutes. */
  chainTimeoutMs?: number;
  now?: () => number;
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
const REPLAY_WINDOW_MS = 5 * 60_000 + 1_000;
const TIMESTAMP = /^\d{13}$/;

/** Turns away every agent without a fresh, unique human proof, before any price is shown. */
export function selfGate(deps: SelfGateDeps): RequestHandler {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const timeoutMs = deps.chainTimeoutMs ?? 8_000;
  // Only verified agents get in here, so a flood of throwaway keys cannot push entries out of it the way it could with
  // the SDK's own 10,000-entry cache.
  const used = new Map<string, number>();
  let lastPrune = startedAt;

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
    if (Number(timestamp) < startedAt) {
      // The replay cache is empty after a restart, so signatures made before it are not accepted.
      sendNotVerified(res, 'TIMESTAMP', 'Request was signed before this gateway started. Sign it again.');
      return;
    }
    if (!(keytype === 'ed25519' ? CANONICAL_ED25519 : CANONICAL_ECDSA).test(signature)) {
      sendNotVerified(res, 'BAD_SIGNATURE', 'Invalid signature (not in canonical encoding)');
      return;
    }

    let result: VerifyOutput;
    try {
      result = await withTimeout(deps.verifier.verify({
        signature,
        timestamp,
        method: req.method,
        url: req.originalUrl,
        body: Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '',
        keytype,
        agentKey,
      }), timeoutMs);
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

    if (deps.requireOfac && result.credentials === undefined) {
      // SDK 0.3.1 lets the request through when getAgentCredentials fails. Here that is a retryable 503, never a pass.
      deps.onChainError?.('CredentialsUnavailable');
      sendChainUnavailable(res);
      return;
    }

    const t = now();
    if (t - lastPrune > 60_000) {
      lastPrune = t;
      for (const [k, expires] of used) if (expires <= t) used.delete(k);
    }
    if (used.has(signature)) {
      sendNotVerified(res, 'REPLAY', 'Replay detected');
      return;
    }
    used.set(signature, Number(timestamp) + REPLAY_WINDOW_MS);

    let nullifier: bigint;
    try {
      nullifier = await withTimeout(deps.resolveHuman(result.agentId), timeoutMs);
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
      agentAddress: result.agentAddress,
      proofExpiresAt: result.proofExpiresAt?.toISOString() ?? null,
      proofExpiringSoon: result.isExpiringSoon === true,
    };
    res.locals.agent = agent;
    res.setHeader('X-Passport-Agent-Id', agent.agentId);
    if (agent.proofExpiresAt) res.setHeader('X-Passport-Proof-Expires-At', agent.proofExpiresAt);
    if (agent.proofExpiringSoon)
      res.setHeader('X-Passport-Proof-Warning', 'Human proof expires within 30 days. Renew it in the Self app to keep access.');
    next();
  };
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DOMException('registry read timed out', 'TimeoutError')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function sendChainUnavailable(res: Response): void {
  res.setHeader('Retry-After', '5');
  res.status(503).json({
    error: 'verification_unavailable',
    reason: 'The Self registry could not be read. No payment was requested. Try again shortly.',
  });
}
