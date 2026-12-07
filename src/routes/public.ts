import type { RequestHandler } from 'express';
import type { ChainReceipts } from '../chainReceipts.js';
import type { Config } from '../config.js';
import { buildFeedbackFile, REPUTATION_ABI, RATING_TAG, type ReputationReader } from '../reputation.js';
import type { GatewayStats } from '../stats.js';

/** Live counters. Counts only, nothing that identifies a person. */
export function statsHandler(config: Config, stats: GatewayStats, chain?: ChainReceipts): RequestHandler {
  return (_req, res) => {
    const onChain = chain?.list();
    res.json({
      ...stats.snapshot(),
      // Read from Celo, so it survives restarts. Counts the most recent payments the gateway has scanned (up to 50).
      paidOnChain: onChain
        ? { count: onChain.length, usd: (onChain.reduce((a, r) => a + Number(r.amountUsd), 0)).toFixed(2) }
        : null,
      freeCallsPerHumanPerUtcDay: config.freeCallsPerHuman,
      maxPaidCallsPerHumanPerUtcDay: config.maxPaidCallsPerHuman || null,
      network: config.network.caip2,
      note: 'Counters for this gateway instance. Every paid call is listed in /v1/receipts with its Celo transaction.',
    });
  };
}

/**
 * The most recent settled x402 payments, each with a block explorer link. Payments this process served carry the
 * Self agent and route (source "gateway"); older ones are rebuilt from Celo after a restart (source "chain").
 */
export function receiptsHandler(stats: GatewayStats, chain?: ChainReceipts): RequestHandler {
  return (_req, res) => {
    const own = stats.receipts().map((r) => ({ ...r, source: 'gateway' as const }));
    const seen = new Set(own.map((r) => r.tx.toLowerCase()));
    const fromChain = (chain?.list() ?? []).filter((r) => !seen.has(r.tx.toLowerCase()));
    const receipts = [...own, ...fromChain].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 50);
    res.json({ receipts });
  };
}

const TX = /^0x[0-9a-fA-F]{64}$/;

/**
 * GET /v1/feedback/:tx?value=0..100 returns the ERC-8004 feedback file for a paid call this gateway served, plus the
 * exact giveFeedback arguments. Only the Self agent that made the call can use it: the file names it as the rater.
 */
export function feedbackHandler(config: Config, stats: GatewayStats): RequestHandler {
  return (req, res) => {
    const tx = String(req.params.tx ?? '');
    const value = Number(req.query.value);
    if (!TX.test(tx) || !Number.isInteger(value) || value < 0 || value > 100) {
      res.status(400).json({ error: 'invalid_query', reason: 'Use /v1/feedback/<0x tx hash>?value=<integer 0-100>.' });
      return;
    }
    if (!config.erc8004AgentId) {
      res.status(404).json({ error: 'not_registered', reason: 'This gateway has no ERC-8004 identity yet.' });
      return;
    }
    const receipt = stats.receipt(tx);
    if (!receipt) {
      res.status(404).json({ error: 'unknown_payment', reason: 'This gateway has no record of a paid call with that transaction.' });
      return;
    }
    const { text, hash } = buildFeedbackFile(config, receipt, value);
    const fileUrl = `${config.publicBaseUrl}/v1/feedback/${receipt.tx}/file.json?value=${value}`;
    if (req.path.endsWith('/file.json')) {
      res.type('application/json').send(text); // exact bytes, so keccak256 of the body equals feedbackHash
      return;
    }
    res.json({
      registry: `${config.network.caip2}:${config.network.erc8004Reputation}`,
      sendFrom: receipt.agentAddress,
      call: {
        function: 'giveFeedback',
        args: {
          agentId: config.erc8004AgentId,
          value,
          valueDecimals: 0,
          tag1: RATING_TAG,
          tag2: receipt.path,
          endpoint: config.publicBaseUrl + receipt.path,
          feedbackURI: fileUrl,
          feedbackHash: hash,
        },
      },
      abi: REPUTATION_ABI.filter((f) => f.name === 'giveFeedback'),
      file: JSON.parse(text) as unknown,
      howTo: 'Send giveFeedback from the Self agent address above (it pays a little CELO gas). npm run feedback in the repo does this for you.',
    });
  };
}

export function reputationHandler(config: Config, reader: ReputationReader | undefined): RequestHandler {
  return async (_req, res) => {
    if (!config.erc8004AgentId || !reader) {
      res.json({ registered: Boolean(config.erc8004AgentId), available: false, reason: 'No ERC-8004 identity or reputation reader on this gateway yet.' });
      return;
    }
    try {
      res.json({ registered: true, available: true, ...(await reader.summary()) });
    } catch {
      res.setHeader('Retry-After', '30');
      res.status(503).json({ error: 'reputation_unavailable', reason: 'The ERC-8004 or Self registry could not be read. Try again shortly.' });
    }
  };
}
