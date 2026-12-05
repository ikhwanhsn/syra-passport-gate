import type { Response } from 'express';

export type GateCode =
  | 'NO_HEADERS'
  | 'BAD_SIGNATURE'
  | 'NOT_REGISTERED'
  | 'PROOF_EXPIRED'
  | 'REPLAY'
  | 'TIMESTAMP'
  | 'OFAC'
  | 'OTHER';

export const SELF_DOCS = 'https://docs.self.xyz/docs/agent-id/quickstart/';

const FIX: Record<GateCode, string> = {
  NO_HEADERS:
    'Register your agent with Self Agent ID (a human scans a passport once), then sign each request with @selfxyz/agent-sdk: new SelfAgent({ privateKey, network }).fetch(url).',
  BAD_SIGNATURE:
    'Sign the exact method, path, query and body you send. Use SelfAgent.fetch, which emits canonical 65-byte lowercase hex signatures.',
  NOT_REGISTERED:
    'The key that signed this request has no human proof on the Self registry for this network. Register it, and check that the body and URL you signed are the ones you sent: a changed byte recovers to a different key.',
  PROOF_EXPIRED: 'Renew the human proof with requestProofRefresh({ agentId, network }).',
  REPLAY: 'Every attempt needs a fresh signature, including the retry that carries an x402 payment.',
  TIMESTAMP: 'Send x-self-agent-timestamp as Unix milliseconds within 5 minutes of current time.',
  OFAC: 'This gateway requires the human behind the agent to pass Self OFAC screening. Register the agent with OFAC disclosure enabled.',
  OTHER: 'See reason. This gateway only accepts agents whose human proof comes from Self.',
};

/** Maps the SDK 0.3.1 error strings (https://docs.self.xyz/docs/agent-id/sdk-integration/) to stable codes. */
export function codeForSelfError(error: string | undefined): GateCode {
  switch (error) {
    case 'Missing agent authentication headers':
      return 'NO_HEADERS';
    case 'Timestamp expired or invalid':
      return 'TIMESTAMP';
    case 'Invalid signature':
    case 'Invalid Ed25519 signature':
    case 'Missing agent key for Ed25519 verification':
      return 'BAD_SIGNATURE';
    case 'Replay detected':
      return 'REPLAY';
    case 'Agent not verified on-chain':
      return 'NOT_REGISTERED';
    case "Agent's human proof has expired":
      return 'PROOF_EXPIRED';
    case "Agent's human did not pass OFAC screening":
      return 'OFAC';
    default:
      return 'OTHER';
  }
}

export function sendNotVerified(res: Response, code: GateCode, reason: string): void {
  res.locals.rejectCode = code; // counted by /v1/stats
  res.status(403).json({ error: 'agent_not_verified', code, reason, fix: FIX[code], docs: SELF_DOCS });
}
