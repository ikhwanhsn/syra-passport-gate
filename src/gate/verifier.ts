import { SelfAgentVerifier } from '@selfxyz/agent-sdk';
import { createPublicClient, http } from 'viem';
import type { Config } from '../config.js';

export interface VerifyInput {
  signature: string;
  timestamp: string;
  method: string;
  url: string;
  body?: string;
  keytype?: string;
  agentKey?: string;
}

export interface VerifyOutput {
  valid: boolean;
  agentId: bigint;
  agentAddress: string;
  error?: string;
  retryAfterMs?: number;
}

export interface Verifier {
  /** Throws when the chain cannot be read. */
  verify(input: VerifyInput): Promise<VerifyOutput>;
}

/** Returns the human's nullifier for an agent. Throws when the chain cannot be read. */
export type HumanResolver = (agentId: bigint) => Promise<bigint>;

/**
 * The Self Agent ID check this product is built on.
 *
 * sybilLimit(0) accepts every agent of a human; the per-human limit is enforced by our own quota, which
 * groups agents by nullifier.
 */
export function createSelfVerifier(config: Config): Verifier {
  return SelfAgentVerifier.create()
    .network(config.network.name)
    .rpc(config.selfRpcUrl)
    .requireSelfProvider()
    .sybilLimit(0)
    .rateLimit({ perMinute: config.rateLimitPerMinute })
    .replayProtection()
    .build();
}

const NULLIFIER_ABI = [
  {
    type: 'function',
    name: 'getHumanNullifier',
    stateMutability: 'view',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ type: 'uint256' }],
  },
] as const;

/**
 * Reads the nullifier from the Self registry ourselves.
 *
 * With sybilLimit(0), @selfxyz/agent-sdk 0.3.1 skips getHumanNullifier and returns nullifier = 0n for everyone
 * (SelfAgentVerifier.checkOnChain). Keying the quota on that value would make all humans share one counter.
 */
export function createHumanResolver(config: Config, ttlMs = 60_000): HumanResolver {
  const client = createPublicClient({ transport: http(config.selfRpcUrl, { timeout: 8_000 }) });
  return cachedResolver(
    (agentId) =>
      client.readContract({
        address: config.network.selfRegistry,
        abi: NULLIFIER_ABI,
        functionName: 'getHumanNullifier',
        args: [agentId],
      }),
    ttlMs,
  );
}

export function cachedResolver(read: HumanResolver, ttlMs: number, maxEntries = 5_000): HumanResolver {
  const cache = new Map<bigint, { value: bigint; expiresAt: number }>();
  return async (agentId) => {
    const hit = cache.get(agentId);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    const value = await read(agentId);
    if (value === 0n) return value; // never cache "no human"
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
    cache.set(agentId, { value, expiresAt: Date.now() + ttlMs });
    return value;
  };
}
