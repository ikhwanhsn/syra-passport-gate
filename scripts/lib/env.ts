import { NETWORKS, type CeloNetwork, type NetworkName } from '../../src/networks.js';

export const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;

export function need(name: string): string {
  const v = env(name);
  if (!v) fail(`${name} is not set. Put it in your local .env (never commit it).`);
  return v;
}

export function needKey(name: string): `0x${string}` {
  const v = need(name);
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) fail(`${name} is not a 0x-prefixed 32-byte hex key.`);
  return v as `0x${string}`;
}

export function fail(message: string): never {
  console.error(`\nRefusing to continue: ${message}`);
  process.exit(1);
}

export function networkFromEnv(): CeloNetwork {
  const n = need('NETWORK');
  if (n !== 'mainnet' && n !== 'testnet') fail('NETWORK must be mainnet or testnet.');
  return NETWORKS[n as NetworkName];
}

/** Real money and permanent records need an explicit yes in the environment. */
export function confirmMainnet(network: CeloNetwork): void {
  if (network.name === 'mainnet' && env('CONFIRM_MAINNET') !== 'yes') fail('mainnet needs CONFIRM_MAINNET=yes.');
}
