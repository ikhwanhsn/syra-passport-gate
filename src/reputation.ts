import { createPublicClient, http, keccak256, pad, stringToBytes, type Address } from 'viem';
import type { Config } from './config.js';
import type { Receipt } from './stats.js';

/**
 * ERC-8004 Reputation Registry v2.0.0, as deployed on Celo (verified source on celo.blockscout.com, implementation
 * 0x16e0FA7f7C56B9a767E34B192B51f921BE31dA34). Only the functions this project calls.
 */
export const REPUTATION_ABI = [
  {
    type: 'function',
    name: 'giveFeedback',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'value', type: 'int128' },
      { name: 'valueDecimals', type: 'uint8' },
      { name: 'tag1', type: 'string' },
      { name: 'tag2', type: 'string' },
      { name: 'endpoint', type: 'string' },
      { name: 'feedbackURI', type: 'string' },
      { name: 'feedbackHash', type: 'bytes32' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'readAllFeedback',
    stateMutability: 'view',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'clientAddresses', type: 'address[]' },
      { name: 'tag1', type: 'string' },
      { name: 'tag2', type: 'string' },
      { name: 'includeRevoked', type: 'bool' },
    ],
    outputs: [
      { name: 'clients', type: 'address[]' },
      { name: 'feedbackIndexes', type: 'uint64[]' },
      { name: 'values', type: 'int128[]' },
      { name: 'valueDecimals', type: 'uint8[]' },
      { name: 'tag1s', type: 'string[]' },
      { name: 'tag2s', type: 'string[]' },
      { name: 'revokedStatuses', type: 'bool[]' },
    ],
  },
] as const;

const SELF_ABI = [
  { type: 'function', name: 'getAgentId', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'isProofFresh', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'getHumanNullifier', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'uint256' }] },
] as const;

/** Tag the EIP uses for a 0-100 quality rating. */
export const RATING_TAG = 'starred';

/**
 * The off-chain feedback file (EIP-8004 "Off-Chain Feedback File Structure") for one paid call this gateway served.
 * It ties the rating to the x402 settlement (proofOfPayment) and to the Self agent that made the call, which is
 * also the address that must send giveFeedback. The bytes are deterministic, so feedbackHash can be checked by anyone.
 */
export function buildFeedbackFile(config: Config, receipt: Receipt, value: number): { text: string; hash: `0x${string}` } {
  if (!config.erc8004AgentId) throw new Error('ERC8004_AGENT_ID is not set: this gateway has no ERC-8004 identity to rate');
  const file = {
    agentRegistry: `${config.network.caip2}:${config.network.erc8004Identity}`,
    agentId: Number(config.erc8004AgentId),
    clientAddress: `${config.network.caip2}:${receipt.agentAddress}`,
    createdAt: receipt.at,
    value,
    valueDecimals: 0,
    tag1: RATING_TAG,
    tag2: receipt.path,
    endpoint: config.publicBaseUrl + receipt.path,
    proofOfPayment: {
      fromAddress: receipt.payer,
      toAddress: config.payTo,
      chainId: String(config.network.chainId),
      txHash: receipt.tx,
    },
    selfAgentId: {
      agentRegistry: `${config.network.caip2}:${config.network.selfRegistry}`,
      agentId: Number(receipt.agentId),
    },
  };
  const text = JSON.stringify(file);
  return { text, hash: keccak256(stringToBytes(text)) };
}

export interface ReputationSummary {
  agentId: string;
  registry: string;
  /** All non-revoked "starred" ratings. */
  ratings: number;
  average: number | null;
  /** Ratings sent by agents with a fresh Self human proof, grouped so each human counts once. */
  humanBacked: { ratings: number; distinctHumans: number; averagePerHuman: number | null };
  checkedAt: string;
}

export interface ReputationReader {
  summary(): Promise<ReputationSummary>;
}

/**
 * Reads this gateway's ERC-8004 ratings and weights them one human, one vote: a rater counts only if it is a Self
 * agent with a fresh proof, and all agents of one human are averaged into a single score. Cached for 5 minutes.
 */
export function createReputationReader(config: Config, ttlMs = 5 * 60_000, maxRaters = 200): ReputationReader {
  if (!config.erc8004AgentId) throw new Error('ERC8004_AGENT_ID is required for the reputation reader');
  const agentId = BigInt(config.erc8004AgentId);
  const client = createPublicClient({ transport: http(config.network.rpcUrl, { timeout: 8_000 }) });
  const self = (functionName: 'getAgentId' | 'isProofFresh' | 'getHumanNullifier', arg: bigint | `0x${string}`) =>
    client.readContract({ address: config.network.selfRegistry, abi: SELF_ABI, functionName, args: [arg as never] }) as Promise<
      bigint | boolean
    >;

  const humanOf = async (rater: Address): Promise<bigint | null> => {
    const id = (await self('getAgentId', pad(rater, { size: 32 }))) as bigint;
    if (id === 0n || !((await self('isProofFresh', id)) as boolean)) return null;
    const nullifier = (await self('getHumanNullifier', id)) as bigint;
    return nullifier === 0n ? null : nullifier;
  };

  let cached: { value: ReputationSummary; at: number } | undefined;
  return {
    async summary() {
      if (cached && Date.now() - cached.at < ttlMs) return cached.value;
      const [clients, , values, decimals] = await client.readContract({
        address: config.network.erc8004Reputation,
        abi: REPUTATION_ABI,
        functionName: 'readAllFeedback',
        args: [agentId, [], RATING_TAG, '', false],
      });
      const ratings = clients.map((c, i) => ({ rater: c, score: Number(values[i]!) / 10 ** decimals[i]! }));
      const raters = [...new Set(clients)].slice(0, maxRaters);
      const humans = new Map<Address, bigint | null>(await Promise.all(raters.map(async (r) => [r, await humanOf(r)] as const)));
      const value = summarize(config, ratings, humans);
      cached = { value, at: Date.now() };
      return value;
    },
  };
}

export function summarize(
  config: Config,
  ratings: { rater: Address; score: number }[],
  humans: Map<Address, bigint | null>,
): ReputationSummary {
  // Anyone can rate anything; scores outside the 0-100 "starred" scale are ignored.
  ratings = ratings.filter((r) => Number.isFinite(r.score) && r.score >= 0 && r.score <= 100);
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const byHuman = new Map<bigint, number[]>();
  for (const r of ratings) {
    const h = humans.get(r.rater);
    if (h) byHuman.set(h, [...(byHuman.get(h) ?? []), r.score]);
  }
  const perHuman = [...byHuman.values()].map((xs) => avg(xs)!);
  return {
    agentId: config.erc8004AgentId ?? '',
    registry: `${config.network.caip2}:${config.network.erc8004Reputation}`,
    ratings: ratings.length,
    average: avg(ratings.map((r) => r.score)),
    humanBacked: {
      ratings: [...byHuman.values()].reduce((a, xs) => a + xs.length, 0),
      distinctHumans: byHuman.size,
      averagePerHuman: avg(perHuman),
    },
    checkedAt: new Date().toISOString(),
  };
}
