import type { RequestHandler } from 'express';
import type { Config } from '../config.js';

export function infoHandler(config: Config): RequestHandler {
  const body = {
    service: 'Syra Passport Gate',
    tagline: 'Machine Money for Agents',
    policy: 'Only agents with a fresh Self Agent ID human proof are served. Free calls are counted per human, not per agent.',
    disclaimer: 'Data and heuristics, not advice.',
    network: config.network.caip2,
    facilitator: config.network.facilitatorUrl,
    payTo: config.paymentsDisabled ? null : config.payTo,
    paymentsEnabled: !config.paymentsDisabled,
    assets: config.network.assets.map(({ symbol, address, decimals }) => ({ symbol, address, decimals })),
    freeCallsPerHumanPerUtcDay: config.freeCallsPerHuman,
    endpoints: Object.values(config.routes).map((r) => ({ method: 'GET', path: r.path, priceUsd: r.priceUsd })),
    identity: {
      erc8004: {
        agentId: config.erc8004AgentId ?? null,
        agentRegistry: `${config.network.caip2}:${config.network.erc8004Identity}`,
      },
      selfAgentId: config.selfAgentId ?? null,
    },
    selfVerification: {
      network: config.network.name,
      registry: config.network.selfRegistry,
      fakeRegistry: config.devFakeVerifier,
      requireSelfProvider: true,
      sybilLimit: 0,
      replayProtection: true,
      perAgentRateLimitPerMinute: config.rateLimitPerMinute,
      requireFreshProof: true,
      requireOfac: config.requireOfac,
      maxPaidCallsPerHumanPerUtcDay: config.maxPaidCallsPerHuman || null,
      groupedBy: 'human nullifier (HMAC, never stored raw)',
    },
    upstreamMode: config.upstream.mode,
    transparency: {
      stats: `${config.publicBaseUrl}/v1/stats`,
      receipts: `${config.publicBaseUrl}/v1/receipts`,
      reputation: `${config.publicBaseUrl}/v1/reputation`,
      feedback: `${config.publicBaseUrl}/v1/feedback/{tx}?value={0-100}`,
      erc8004Reputation: `${config.network.caip2}:${config.network.erc8004Reputation}`,
    },
    headers: {
      'X-Passport-Agent-Id': 'Self Agent ID of the calling agent',
      'X-Passport-Human-Quota-Remaining': 'Free calls left today for this human, across all their agents',
      'X-Passport-Human-Paid-Calls-Remaining': 'Paid calls left today under the per-human spend cap',
      'X-Passport-Proof-Expires-At': 'When the human proof expires',
      'X-Passport-Proof-Warning': 'Present when the proof expires within 30 days',
    },
  };
  return (_req, res) => {
    res.json(body);
  };
}
