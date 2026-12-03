import { SelfAgent } from '@selfxyz/agent-sdk';
import { generatePrivateKey, type PrivateKeyAccount } from 'viem/accounts';
import { PassportClient, SpendTracker, selfSignedFetch, type BuyerOptions, type PassportResponse } from '../../src/client/passportClient.js';
import type { CeloNetwork } from '../../src/networks.js';

export interface StoryOptions {
  baseUrl: string;
  network: CeloNetwork;
  agentA: Pick<SelfAgent, 'fetch'>;
  agentB: Pick<SelfAgent, 'fetch'>;
  buyer?: PrivateKeyAccount;
  maxUsdPerCall: string;
  sessionBudgetUsd: string;
}

export interface StoryResult {
  failures: string[];
  receipt: PassportResponse['receipt'];
}

const PATH = '/v1/lp/pools?sort=apr&limit=3';

/** The whole product in order. Returns what did not behave as documented. */
export async function runStory(o: StoryOptions): Promise<StoryResult> {
  const failures: string[] = [];
  const check = (ok: boolean, what: string) => {
    console.log(`   ${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) failures.push(what);
  };
  const show = (r: PassportResponse) => {
    const b = r.body as Record<string, unknown> | null;
    const reason = b && typeof b === 'object' ? [b.code, b.reason].filter(Boolean).join(': ') : '';
    console.log(`   HTTP ${r.status}${r.agentId ? `  agent ${r.agentId}` : ''}${r.quotaRemaining !== null ? `  human quota remaining ${r.quotaRemaining}` : ''}${reason ? `\n   ${reason}` : ''}`);
  };
  const code = (r: PassportResponse) => (r.body as { code?: string } | null)?.code;

  const info = (await new PassportClient(o.baseUrl, null).get('/v1/info')).body as { network?: string; freeCallsPerHumanPerUtcDay?: number };
  if (info?.network !== o.network.caip2) throw new Error(`Gateway is on ${info?.network ?? 'unknown'}, expected ${o.network.caip2}`);
  const limit = info.freeCallsPerHumanPerUtcDay ?? 0;

  console.log('\n1. Unsigned request');
  let r = await new PassportClient(o.baseUrl, null).get(PATH);
  show(r);
  check(r.status === 403 && code(r) === 'NO_HEADERS', 'turned away with NO_HEADERS');

  console.log('\n2. Signed by a key with no human behind it');
  const stranger = new SelfAgent({ privateKey: generatePrivateKey(), network: o.network.name });
  r = await new PassportClient(o.baseUrl, stranger).get(PATH);
  show(r);
  check(r.status === 403 && code(r) === 'NOT_REGISTERED', 'turned away with NOT_REGISTERED, no price shown');

  const tracker = new SpendTracker(o.sessionBudgetUsd);
  const buyer: BuyerOptions | undefined = o.buyer && {
    account: o.buyer,
    network: o.network,
    maxUsdPerCall: o.maxUsdPerCall,
    sessionBudgetUsd: o.sessionBudgetUsd,
  };
  const a = new PassportClient(o.baseUrl, o.agentA, buyer, tracker);
  const b = new PassportClient(o.baseUrl, o.agentB, buyer, tracker);

  console.log(`\n3. Agents A and B of the same human share ${limit} free calls`);
  const seen: number[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < limit; i++) {
    const who = i % 2 === 0 ? 'A' : 'B';
    console.log(`   agent ${who}`);
    r = await (who === 'A' ? a : b).get(PATH);
    show(r);
    if (r.status === 402) break; // some of today's quota was already used
    check(r.status === 200, `agent ${who} served for free`);
    if (r.agentId) ids.add(r.agentId);
    seen.push(Number(r.quotaRemaining));
  }
  check(seen.length > 1 && seen.every((v, i) => i === 0 || v === seen[i - 1]! - 1), `one counter across both agents (${seen.join(' -> ') || 'quota already used today'})`);
  check(ids.size === 2, 'two different Self agent IDs were used');

  console.log('\n4. Quota spent: both agents now see a price');
  for (const [who, c] of [['A', a], ['B', b]] as const) {
    r = await c.get(PATH);
    console.log(`   agent ${who}`);
    show(r);
    check(r.status === 402, `agent ${who} gets 402`);
  }

  console.log('\n5. Replay: one signed request sent twice');
  let captured: { url: string; headers: Record<string, string> } | undefined;
  const recorder = selfSignedFetch({
    fetch: async (url, init) => {
      const agent = o.agentA as SelfAgent;
      const headers = { ...(init?.headers as Record<string, string>), ...(await agent.signRequest('GET', url)) };
      captured = { url, headers };
      return fetch(url, { headers });
    },
  });
  await (await recorder(`${o.baseUrl}${PATH}`)).text();
  const again = await fetch(captured!.url, { headers: captured!.headers });
  const replayCode = ((await again.json()) as { code?: string }).code;
  console.log(`   HTTP ${again.status} ${replayCode ?? ''}`);
  check(again.status === 403 && replayCode === 'REPLAY', 'second copy rejected with REPLAY');

  let receipt: PassportResponse['receipt'] = null;
  if (buyer) {
    console.log('\n6. Agent A pays over x402 on Celo (the paid retry is signed again)');
    r = await a.getPaying(PATH);
    show(r);
    receipt = r.receipt;
    check(r.status === 200 && receipt !== null, 'paid call served with a settlement transaction');
    if (receipt) console.log(`   tx ${receipt.transaction}\n   ${receipt.explorer}`);
    console.log(`   spent $${tracker.spentUsd} of $${o.sessionBudgetUsd} allowed this session`);
  } else {
    console.log('\n6. Payment skipped (run with --pay and ALLOW_DEMO_SPEND=1 to pay)');
  }
  return { failures, receipt };
}
