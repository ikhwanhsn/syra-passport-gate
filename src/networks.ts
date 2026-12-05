import { getAddress, type Address } from 'viem';

export type NetworkName = 'mainnet' | 'testnet';

export interface PaymentAsset {
  symbol: string;
  address: Address;
  decimals: 6;
  /** EIP-712 domain, taken from https://x402.celo.org/skill.md. Not the ticker symbol. */
  extra: { name: string; version: string };
}

export interface CeloNetwork {
  name: NetworkName;
  chainId: number;
  caip2: `eip155:${number}`;
  rpcUrl: string;
  facilitatorUrl: string;
  explorerTx: string;
  selfRegistry: Address;
  erc8004Identity: Address;
  /** ERC-8004 Reputation Registry. Checked on-chain: getIdentityRegistry() returns erc8004Identity, getVersion() 2.0.0. */
  erc8004Reputation: Address;
  assets: PaymentAsset[];
}

const asset = (symbol: string, address: string, name: string, version: string): PaymentAsset => ({
  symbol,
  address: getAddress(address),
  decimals: 6,
  extra: { name, version },
});

export const NETWORKS: Record<NetworkName, CeloNetwork> = {
  mainnet: {
    name: 'mainnet',
    chainId: 42220,
    caip2: 'eip155:42220',
    rpcUrl: 'https://forno.celo.org',
    facilitatorUrl: 'https://api.x402.celo.org',
    explorerTx: 'https://celoscan.io/tx/',
    selfRegistry: '0xaC3DF9ABf80d0F5c020C06B04Cced27763355944',
    erc8004Identity: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
    erc8004Reputation: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
    assets: [
      asset('USDC', '0xcebA9300f2b948710d2653dD7B07f33A8B32118C', 'USDC', '2'),
      asset('USDT', '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', 'Tether USD', '1'),
    ],
  },
  testnet: {
    name: 'testnet',
    chainId: 11142220,
    caip2: 'eip155:11142220',
    rpcUrl: 'https://forno.celo-sepolia.celo-testnet.org',
    facilitatorUrl: 'https://api.x402.sepolia.celo.org',
    explorerTx: 'https://celo-sepolia.blockscout.com/tx/',
    selfRegistry: '0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379',
    erc8004Identity: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
    erc8004Reputation: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
    assets: [asset('USDC', '0x01C5C0122039549AD1493B8220cABEdD739BC44E', 'USDC', '2')],
  },
};

/** Fee-currency adapters. Two of them report the real token's name and symbol with 18 decimals. */
export const LOOKALIKE_ASSETS: ReadonlySet<string> = new Set(
  [
    '0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72', // USDT adapter
    '0x0357EE22278c922e1D36cFe6b899269b161880C4', // USAT adapter
    '0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B', // USDC adapter
  ].map((a) => a.toLowerCase()),
);

export function assertPaymentAsset(address: string, decimals: number): void {
  if (LOOKALIKE_ASSETS.has(address.toLowerCase()))
    throw new Error(`Payment asset ${address} is a Celo fee-currency adapter, not a token`);
  if (decimals !== 6) throw new Error(`Payment asset ${address} has ${decimals} decimals, expected 6`);
}

const DECIMALS_ABI = [
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
] as const;

export interface DecimalsReader {
  readContract(args: { address: Address; abi: typeof DECIMALS_ABI; functionName: 'decimals' }): Promise<number>;
}

/** Startup check against the chain, so a wrong asset address can never be priced. */
export async function assertAssetsOnchain(net: CeloNetwork, client: DecimalsReader): Promise<void> {
  for (const a of net.assets) {
    const d = await client.readContract({ address: a.address, abi: DECIMALS_ABI, functionName: 'decimals' });
    assertPaymentAsset(a.address, Number(d));
  }
}
