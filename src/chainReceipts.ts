import { getAddress, parseAbiItem, type Address, type Hash } from 'viem';
import type { Config } from './config.js';
import { baseUnitsToUsd } from './money.js';

/**
 * A settled x402 payment rebuilt from Celo itself. The in-memory receipts (stats.ts) are lost whenever the process
 * restarts or a free host sleeps; these are not. The chain does not say which Self agent or route a payment was for,
 * so those fields are null.
 */
export interface ChainReceipt {
  tx: string;
  network: string;
  explorer: string;
  amountUsd: string;
  asset: string;
  payer: string;
  at: string;
  block: string;
  path: null;
  agentId: null;
  agentAddress: null;
  source: 'chain';
}

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
/** EIP-3009 AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce): emitted by transferWithAuthorization. */
const AUTHORIZATION_USED = '0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5';
/** forno.celo.org refuses eth_getLogs over more than 5000 blocks. */
export const MAX_LOG_RANGE = 5000n;

/** The subset of a viem public client this module reads with, so tests can pass a fake. */
export interface ChainReader {
  getBlockNumber(): Promise<bigint>;
  getLogs(args: {
    address: Address;
    event: typeof TRANSFER;
    args: { to: Address };
    fromBlock: bigint;
    toBlock: bigint;
  }): Promise<unknown[]>;
  getTransactionReceipt(args: { hash: Hash }): Promise<{ status: string; logs: { address: string; topics: readonly string[] }[] }>;
  getBlock(args: { blockNumber: bigint }): Promise<{ timestamp: bigint }>;
}

export interface ChainReceipts {
  /** Newest first. */
  list(): ChainReceipt[];
  /** One scan from the last block seen up to the chain head. Never throws; the cursor only moves on success. */
  refresh(): Promise<void>;
  start(intervalMs?: number): void;
  stop(): void;
}

/**
 * Payments to PayTo in any accepted stablecoin, counted only when the same transaction used an EIP-3009 authorization
 * from the payer. That is how x402 "exact" settles, so plain transfers to PayTo (funding, airdrops, spam) are left out.
 */
export function createChainReceipts(
  config: Config,
  client: ChainReader,
  fromBlock: bigint,
  onError: (message: string) => void = () => {},
  maxReceipts = 50,
): ChainReceipts {
  const assets = config.network.assets;
  let next = fromBlock;
  let found: ChainReceipt[] = [];
  let running: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;

  const isX402 = async (tx: Hash, token: Address, payer: Address): Promise<boolean> => {
    const r = await client.getTransactionReceipt({ hash: tx });
    if (r.status !== 'success') return false;
    const payerTopic = `0x${payer.slice(2).toLowerCase().padStart(64, '0')}`;
    return r.logs.some(
      (l) => l.address.toLowerCase() === token.toLowerCase() && l.topics[0] === AUTHORIZATION_USED && l.topics[1]?.toLowerCase() === payerTopic,
    );
  };

  const scan = async (from: bigint, to: bigint): Promise<ChainReceipt[]> => {
    const out: ChainReceipt[] = [];
    for (const a of assets) {
      const logs = (await client.getLogs({ address: a.address, event: TRANSFER, args: { to: config.payTo }, fromBlock: from, toBlock: to })) as {
        transactionHash: Hash;
        blockNumber: bigint;
        args: { from: Address; value: bigint };
      }[];
      for (const l of logs) {
        if (!(await isX402(l.transactionHash, a.address, l.args.from))) continue;
        const { timestamp } = await client.getBlock({ blockNumber: l.blockNumber });
        out.push({
          tx: l.transactionHash,
          network: config.network.caip2,
          explorer: config.network.explorerTx + l.transactionHash,
          amountUsd: baseUnitsToUsd(l.args.value),
          asset: a.symbol,
          payer: getAddress(l.args.from),
          at: new Date(Number(timestamp) * 1000).toISOString(),
          block: l.blockNumber.toString(),
          path: null,
          agentId: null,
          agentAddress: null,
          source: 'chain',
        });
      }
    }
    return out;
  };

  const refresh = async (): Promise<void> => {
    try {
      const head = await client.getBlockNumber();
      while (next <= head) {
        const to = next + MAX_LOG_RANGE - 1n < head ? next + MAX_LOG_RANGE - 1n : head;
        const got = await scan(next, to);
        const seen = new Set(found.map((r) => r.tx.toLowerCase()));
        const fresh = got.filter((r) => !seen.has(r.tx.toLowerCase()));
        found = [...fresh, ...found].sort((x, y) => Number(BigInt(y.block) - BigInt(x.block))).slice(0, maxReceipts);
        next = to + 1n; // only after the whole range was read
      }
    } catch (err) {
      onError(err instanceof Error ? err.message.split('\n')[0]! : 'unknown error');
    }
  };

  return {
    list: () => [...found],
    refresh: () => (running ??= refresh().finally(() => (running = undefined))),
    start(intervalMs = 60_000) {
      void this.refresh();
      timer = setInterval(() => void this.refresh(), intervalMs);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
    },
  };
}
