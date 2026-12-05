import { SelfAgentVerifier } from '@selfxyz/agent-sdk';
import { zeroPadValue, ZeroAddress, getAddress } from 'ethers';
import type { HumanResolver, Verifier } from './verifier.js';

export interface FakeAgent {
  address: string;
  agentId: bigint;
  nullifier: bigint;
  /** Defaults: verified, fresh, Self provider. */
  fresh?: boolean;
  provider?: string;
  /** Days until the human proof expires. Default 90. */
  expiresInDays?: number;
  /** OFAC screening result. Default passed. 'unreadable' makes the credentials read fail. */
  ofac?: boolean | 'unreadable';
}

const SELF_PROVIDER = '0x4b036aFD959B457A208F676cf44Ea3ef73Ea3E3d';

/**
 * Local development and tests only. Runs the REAL SDK verifier (signatures, timestamps, replay, rate limit) and
 * replaces only the on-chain registry with an in-memory table. config.ts refuses this on mainnet and in production.
 */
export function createFakeRegistryVerifier(
  agents: FakeAgent[],
  opts: { perMinute?: number; chainDown?: () => boolean; requireOfac?: boolean } = {},
): { verifier: Verifier; resolveHuman: HumanResolver } {
  const byKey = new Map(agents.map((a) => [zeroPadValue(getAddress(a.address), 32).toLowerCase(), a]));
  const byId = new Map(agents.map((a) => [a.agentId, a]));
  const guard = <T>(value: T): Promise<T> =>
    opts.chainDown?.() ? Promise.reject(new Error('rpc unreachable')) : Promise.resolve(value);

  let builder = SelfAgentVerifier.create()
    .network('testnet')
    .sybilLimit(0)
    .rateLimit({ perMinute: opts.perMinute ?? 1_000 })
    .replayProtection()
    .cacheTtl(0);
  if (opts.requireOfac) builder = builder.requireOFAC();
  const verifier = builder.build();
  (verifier as unknown as { registry: unknown }).registry = {
    isVerifiedAgent: (k: string) => guard(byKey.has(k.toLowerCase())),
    getAgentId: (k: string) => guard(byKey.get(k.toLowerCase())?.agentId ?? 0n),
    isProofFresh: (id: bigint) => guard(byId.get(id)?.fresh ?? true),
    proofExpiresAt: (id: bigint) =>
      guard(BigInt(Math.floor(Date.now() / 1000) + 86_400 * (byId.get(id)?.expiresInDays ?? 90))),
    getAgentCredentials: (id: bigint) => {
      const ofac = byId.get(id)?.ofac ?? true;
      if (ofac === 'unreadable') return Promise.reject(new Error('credentials unreadable'));
      return guard({ nationality: '', olderThan: 18n, ofac: [ofac, ofac, ofac] });
    },
    getProofProvider: (id: bigint) => guard(byId.get(id)?.provider ?? SELF_PROVIDER),
    selfProofProvider: () => guard(SELF_PROVIDER),
    getHumanNullifier: (id: bigint) => guard(byId.get(id)?.nullifier ?? 0n),
    getAgentCountForHuman: () => guard(1n),
  };
  return { verifier, resolveHuman: (id) => guard(byId.get(id)?.nullifier ?? 0n) };
}

/** Parses DEV_VERIFIED_AGENTS="0xabc:alice,0xdef:alice". Same label means same human. */
export function parseDevAgents(spec: string): FakeAgent[] {
  const humans = new Map<string, bigint>();
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const [address = ZeroAddress, human = 'dev'] = entry.split(':');
      if (!humans.has(human)) humans.set(human, BigInt(humans.size + 1) << 200n);
      return { address: getAddress(address), agentId: BigInt(i + 1), nullifier: humans.get(human)! };
    });
}
