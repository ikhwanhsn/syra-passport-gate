# Syra Passport Gate

**Machine Money for Agents, for agents with a real human behind them.**

A Celo x402 gateway that sells Syra intelligence only to agents backed by a real, unique human. Every human gets a free daily allowance that all of their agents share. After that, agents pay per call in stablecoins on Celo. An agent with no human proof is turned away before it even sees a price.

Built for *Agents Open for Business* (Loops House x Celo), **Track 3: Self Agent ID, Verified Agent Payments**. All code in this repo was written after 20 Nov 2026 for this hackathon. It is a new, Celo-only codebase and shares no code with Syra's private main repo.

**Judges:** start with [JUDGES.md](JUDGES.md). It lists every requirement with where to check it, on-chain and in code. `npm run judge -- https://syra-passport-gate.onrender.com` checks the live deployment and the on-chain records with no keys.

## Proof on Celo mainnet

| What | Value |
| --- | --- |
| Live gateway | https://syra-passport-gate.onrender.com ([stats](https://syra-passport-gate.onrender.com/v1/stats), [receipts](https://syra-passport-gate.onrender.com/v1/receipts)) |
| Self Agent ID | [296](https://agent-api.self.xyz/api/agent/info/42220/296) and [297](https://agent-api.self.xyz/api/agent/info/42220/297) (two agents, one human) |
| ERC-8004 identity | [10313](https://8004scan.io/agents/celo/10313), registration tx [0x34d1cac8…074a7b](https://celoscan.io/tx/0x34d1cac836ab3e61b353100d79627350209aa4b8ad028aa46ba8dbd186074a7b) (carries the Loops attribution tag) |
| x402 payment through Celo's facilitator | [0x398ec6f0…3173e2](https://celoscan.io/tx/0x398ec6f0b914b47f256ca83357b8d98727d59bdea79d230427a30f68bc3173e2): 0.05 USD₮ from the demo buyer to PayTo `0x532f967b02f2Cb4021fBf9a24f641caE81bE3C31`, paid by Self agent 296 |
| Self check before serving, pricing or limiting | [src/gate/selfGate.ts#L44](src/gate/selfGate.ts#L44) |
| Demo video, X post | {{DEMO_URL}}, {{X_POST_URL}} |

Values still in `{{braces}}` have not happened yet. We leave them blank rather than claim them.

## Built during the hackathon

Everything in this repo was written from 3 Dec 2026 (see the git history) for *Agents Open for Business*: the Self Agent ID gate, the per-human allowance and spend cap, the x402 paywall on Celo, public stats and receipts, ERC-8004 reputation with proof of payment, the MCP server, the scripts and the landing page. Syra's existing API is used only as the paid upstream data source.

## What Syra is

Syra ([syraa.fun](https://syraa.fun), [@syra_agent](https://x.com/syra_agent)) is "Machine Money for Agents": pay-per-call agent APIs over x402 ([catalog](https://api.syraa.fun/openapi.json)), an MCP server ([`@syra-ai/mcp-server`](https://www.npmjs.com/package/@syra-ai/mcp-server)), an x402 helper ([`@syra-ai/x402-payer`](https://www.npmjs.com/package/@syra-ai/x402-payer)), a Telegram bot, autonomous trading desks, an LP agent and terminal on Meteora, and the $SYRA token on Solana.

## Named user and real job

> To be filled in with a real person or business before submission.

- **User:** {{USER_NAME}}
- **Job done:** {{JOB}}
- **Time or money saved:** {{SAVINGS}}

## 60-second quickstart (no keys, no funds)

Needs Node 22 or newer.

```bash
npm ci
npm run demo:local
```

That runs the real gate, quota, paywall and Self SDK signature checks in one process. Only the Self registry is simulated, and data is example data. You will see an unsigned agent rejected, a stranger's agent rejected, two agents of one human draining one counter (2, 1, 0), both seeing a price, and a replayed request rejected.

To run it as a server:

```bash
npm run dev
curl -s localhost:8787/v1/info
curl -si localhost:8787/v1/lp/pools
```

The server starts with no verified agents. To let a local key through, start it with `DEV_VERIFIED_AGENTS=0xYourAgentAddress:alice npm run dev`. The simulated registry is refused on mainnet and in production.

## How a request flows

```mermaid
flowchart TD
  A[Agent request] --> B{Self Agent ID check}
  B -- no headers, bad signature, not registered, expired, replay --> X[403 with reason, no price]
  B -- registry unreachable --> Y[503, nothing charged]
  B -- verified --> C[Read human nullifier from Self registry]
  C --> D{Valid query?}
  D -- no --> Z[400]
  D -- yes --> E{Human has free calls left today?}
  E -- yes --> F[Reserve a free call]
  E -- no --> G{x402 payment on Celo?}
  G -- no --> P[402 price]
  G -- valid --> H[Syra upstream]
  F --> H
  H -- ok --> I[200. Count the free call or settle the payment]
  H -- fails --> J[502 or 503. Free call handed back, payment not settled]
```

## How Self Agent ID is central

Remove Self and nothing works: identity decides who is served, who pays, and whose allowance is used.

| What | Where |
| --- | --- |
| `SelfAgentVerifier` configuration | [src/gate/verifier.ts#L43](src/gate/verifier.ts#L43) |
| The check that runs before anything is served or priced | [src/gate/selfGate.ts#L44](src/gate/selfGate.ts#L44) |
| Registry read of the human's nullifier | [src/gate/verifier.ts#L83](src/gate/verifier.ts#L83) |
| Gate placed ahead of quota and paywall | [src/app.ts#L87](src/app.ts#L87) |
| Free call or price, decided per human | [src/routes/serve.ts#L27](src/routes/serve.ts#L27) |
| Nullifier hidden behind a keyed hash | [src/gate/quota.ts#L9](src/gate/quota.ts#L9) |
| Shared allowance, safe under parallel calls | [src/gate/quota.ts#L85](src/gate/quota.ts#L85) |
| Every attempt signed again, including the paid retry | [src/client/passportClient.ts#L16](src/client/passportClient.ts#L16) |
| OFAC policy that fails closed when credentials cannot be read | [src/gate/selfGate.ts#L108](src/gate/selfGate.ts#L108) |
| Per-human daily cap on paid calls, before any price | [src/routes/serve.ts#L27](src/routes/serve.ts#L27) |
| ERC-8004 feedback file with x402 proof of payment | [src/reputation.ts#L63](src/reputation.ts#L63) |
| Reputation weighted one human, one vote | [src/reputation.ts#L109](src/reputation.ts#L109) |

Three things we found while integrating SDK 0.3.1, which may help other builders:

1. **`sybilLimit(0)` returns `nullifier = 0n`.** The verifier skips the sybil reads when the limit is off, so grouping by the returned nullifier would put every human in one bucket. We read `getHumanNullifier` from the registry ourselves and refuse a zero.
2. **`wrapFetchWithPayment(agent.fetch.bind(agent), client)` throws.** The x402 client passes a `Request`; `SelfAgent.fetch` expects a URL string. Our adapter unpacks it and re-signs.
3. **Credential policies fail open on a read error.** With `requireOFAC()`, the verifier skips the check when `getAgentCredentials` throws. Our gate answers 503 instead of letting the agent through.
4. **Replay protection compares signature text.** One signature has several valid encodings, so we accept only the form the SDK emits ([src/gate/selfGate.ts#L38](src/gate/selfGate.ts#L38)).

## Endpoints

| Endpoint | Price after free calls | Returns |
| --- | --- | --- |
| `GET /v1/lp/pools?sort=&quote=&minTvl=&limit=` | $0.05 | Meteora LP pools with fee APR, TVL, risk band, and a 0-100 `lpScore` with a `scoreInputs` receipt |
| `GET /v1/token/check?mint=` | $0.03 | One SAFE / CAUTION / AVOID verdict with reasons |
| `GET /` | free | Landing page in a browser, with a live rejection demo. Other clients are redirected to `/v1/info` |
| `GET /v1/info` | free | Prices, network, payTo, quota, Self policy |
| `GET /v1/stats` | free | Live counters: agents turned away by reason, free and paid calls, distinct humans. Counts only |
| `GET /v1/receipts` | free | Latest settled x402 payments, each with its Celo explorer link |
| `GET /v1/reputation` | free | This gateway's ERC-8004 ratings, with the human-backed subset counted one human, one vote |
| `GET /v1/feedback/{tx}?value=0-100` | free | ERC-8004 feedback file and `giveFeedback` arguments for a paid call, for the agent that paid |
| `GET /agent.json` | free | ERC-8004 registration file |
| `GET /health` | free | Liveness |

`sort`: apr, tvl, volume, fees. `quote`: all, sol, usdc. `limit`: 1 to 100.

Unsigned request:

```bash
curl -s https://syra-passport-gate.onrender.com/v1/lp/pools
```

```json
{
  "error": "agent_not_verified",
  "code": "NO_HEADERS",
  "reason": "Missing agent authentication headers",
  "fix": "Register your agent with Self Agent ID ...",
  "docs": "https://docs.self.xyz/docs/agent-id/quickstart/"
}
```

Codes: `NO_HEADERS`, `BAD_SIGNATURE`, `NOT_REGISTERED`, `PROOF_EXPIRED`, `REPLAY`, `TIMESTAMP`, `OFAC`, `OTHER`. All are 403, missing headers included, so an agent has one status and one shape to handle. A registry or facilitator that cannot be reached is 503 and rate limits are 429.

Verified agent, allowance used:

```json
{
  "error": "payment_required",
  "reason": "Your human has used today's free calls. All of their agents share that allowance.",
  "priceUsd": "0.05",
  "network": "eip155:42220",
  "assets": ["USDC", "USDT"],
  "payTo": "0x..."
}
```

The x402 v2 requirements are in the `payment-required` header.

Response headers:

- `X-Passport-Agent-Id`: the caller's Self Agent ID.
- `X-Passport-Human-Quota-Remaining`: free calls left today for this human, across all their agents.
- `X-Passport-Human-Paid-Calls-Remaining`: paid calls left today under the spend cap.
- `X-Passport-Proof-Expires-At` and, within 30 days of expiry, `X-Passport-Proof-Warning`.
- `payment-response` on paid calls, with the settlement tx hash.

Successful responses also carry `passport: { agentId, proofExpiresAt, proofExpiringSoon }` in the body.

## Self policy

- **Fresh proof only.** The SDK checks `isProofFresh`; an expired proof is `403 PROOF_EXPIRED`. Agents are warned 30 days ahead in a header.
- **Per-human allowance.** `FREE_CALLS_PER_HUMAN` free calls a day, shared by all agents of one person (below).
- **Per-human spend cap.** `MAX_PAID_CALLS_PER_HUMAN_PER_DAY` (default 200) paid calls a day across all of a person's agents. Past it, `429 human_daily_cap` before any price, so a runaway agent cannot drain its human. A price quote does not count; a failed call is handed back.
- **OFAC screening (optional).** `REQUIRE_OFAC=1` serves only agents whose human passed Self's OFAC check, and answers 503 rather than passing an agent whose credentials cannot be read.

## Human-backed reputation (ERC-8004)

Anyone can write ERC-8004 feedback, and published studies of the registry find most raters look like sybils and almost no feedback carries a proof of payment. Passport Gate closes both gaps:

1. After a paid call, the agent that paid fetches `/v1/feedback/{tx}?value=90`. The gateway returns an ERC-8004 feedback file that names that Self agent as the rater and the x402 settlement as `proofOfPayment`, plus its keccak256 hash.
2. The agent sends `giveFeedback` to the Celo Reputation Registry from its Self agent address: `npm run feedback -- --tx=0x... --value=90 --send` (dry run without `--send`). The script checks the hash before sending and adds the attribution tag when `ATTRIBUTION_CODE` is set.
3. `/v1/reputation` reads every rating, keeps only raters that are Self agents with a fresh proof, and averages per human first, so one person with ten agents still has one vote.

The registry ABI was checked against the verified Celo deployment (Reputation Registry 2.0.0, `0x8004BAa1…9b63` on mainnet, `0x8004B663…8713` on Sepolia) by simulation only. No feedback has been sent yet.

## Per-human quota

- `FREE_CALLS_PER_HUMAN` (default 3) per UTC day, counted per human. Ten agents of one person share three calls.
- The key is HMAC-SHA256 of the nullifier with a secret salt. Nullifiers are public onchain, so a plain hash could be reversed. The raw value is never stored or logged.
- A call is reserved before the upstream request and counted only if it succeeds.
- Stores: `memory` (default) or `file` (needs a persistent disk). `QuotaStore` is a two-method async interface, so Redis can be added. It is not included.

## Use it from Claude or Cursor (MCP)

```json
{
  "mcpServers": {
    "syra-passport-gate": {
      "command": "npx",
      "args": ["tsx", "src/mcp/server.ts"],
      "cwd": "/absolute/path/to/syra-passport-gate",
      "env": {
        "GATEWAY_URL": "https://syra-passport-gate.onrender.com",
        "NETWORK": "mainnet",
        "SELF_AGENT_PRIVATE_KEY": "",
        "BUYER_PRIVATE_KEY": "",
        "BUYER_MAX_USD_PER_CALL": "0.10",
        "BUYER_SESSION_BUDGET_USD": "0.50"
      }
    }
  }
}
```

If your client ignores `cwd`, use an absolute path to `src/mcp/server.ts`. Tools: `passport_gate_info`, `lp_pools`, `token_check`. Leave `BUYER_PRIVATE_KEY` empty to use free calls only. Use a small dedicated wallet.

## Testnet runbook (Celo Sepolia, mock passport)

1. Copy `.env.example` to `.env`, set `NETWORK=testnet`, `SELLER_PAY_TO`, `X402_API_KEY`, `QUOTA_SALT`.
2. `npm run register:self -- --label a`, scan with a mock passport, then repeat with `--label b`.
3. Start the gateway: `npm run build`, then `node --env-file=.env dist/server.js`.
4. Fund the buyer with testnet USDC at [faucet.circle.com](https://faucet.circle.com).
5. Set `GATEWAY_URL` and the demo keys, then `ALLOW_TESTNET_E2E=1 npm run e2e:testnet`.

## Mainnet runbook

Follow [docs/DEPLOY.md](docs/DEPLOY.md) and [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md). Self needs a real passport or supported ID card on mainnet.

```bash
ALLOW_MAINNET_E2E=1 CONFIRM_MAINNET=yes npm run e2e:mainnet
```

## Checks

```bash
npm ci && npm run verify
```

Tests run offline with the real SDK verifier, the real x402 client and server, a fake registry and a fake facilitator.

## Roadmap

Passport Gate is Syra's way onto Celo: agents with a verified human behind them pay per call over x402, and Self Agent ID decides who is served, who pays and who is limited. Dates are targets, not promises.

### Phase 0: hackathon (by 7 Dec 2026)

Built and tested offline:

- [x] Self Agent ID gate before any price, with fresh-proof check, expiry warning and optional OFAC policy
- [x] Free daily allowance per human, shared by all of their agents (keyed by the Self nullifier)
- [x] Per-human daily cap on paid calls
- [x] x402 on Celo (USDC, USDT) through the Celo facilitator
- [x] Public stats and receipts, human-backed ERC-8004 reputation with proof of payment
- [x] stdio MCP server, landing page with a live rejection demo

On Celo mainnet (owner steps, see [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md)):

- [ ] Deployed, with Self Agent ID and ERC-8004 identity registered from the entry wallet
- [ ] PayTo registered with Loops, attribution tag on our own transactions
- [ ] First paid call by an agent outside the team, and its ERC-8004 rating

### Phase 1: hardening and Celo fit (December 2026)

- Shared store (quota, replay, spend caps) so the gate can run more than one instance
- Celo-native data endpoints next to the Solana LP and token routes
- Hosted MCP endpoint (Streamable HTTP) listed in `/agent.json`
- Listing on Celo's agent marketplace, plus OpenAPI and `llms.txt`

### Phase 2: human-backed trust (Q1 2027)

- A public reviewer list of human-backed raters, and reputation in the 402 response so agents can see it before paying
- Access tiers from Self disclosures and Celo Agent Visa levels
- Apply to the Prezenti Frontier grant for Celo agent infrastructure (applications close 29 Dec 2026)

### Phase 3: reusable infrastructure (2027)

- Extract the gate (Self verify, nullifier quota, x402) into open-source middleware any Celo x402 seller can drop in
- Accept x402 on other networks while identity stays on Celo, so non-Celo agents can buy too

Not in scope: trading performance claims, financial advice, holding user funds.

## Honest limitations

- Replay protection, rate limits and the upstream budget live in one process's memory. Run one instance. A restart clears them, and signatures made before the restart are refused.
- Render's free disk is ephemeral: free calls reset when the service restarts or sleeps, unless `QUOTA_STORE=file` points at a persistent disk.
- Self status is cached for up to one minute, so a revoked agent can keep working that long.
- `/v1/stats` and `/v1/receipts` describe one instance. With `QUOTA_STORE=file` they survive restarts; otherwise they reset. Receipts keep the last 50 payments.
- `/v1/reputation` reads up to 200 raters and caches for 5 minutes. The rating itself is the buyer's opinion; the gateway only attests that the payment happened.
- `lpScore` is a heuristic on the fields Syra returned for that one response. Fee APR is ranked within the response, so scores are not comparable between responses.
- Payment settles after data is fetched. If settlement fails the agent gets nothing, but we may have paid upstream. Spend caps bound this.
- Free calls cost us upstream money. They may use at most half of the daily budget, so they cannot lock out paying agents.
- Open questions are in [docs/UNVERIFIED.md](docs/UNVERIFIED.md).

## Security notes

- Agent identity is recovered from the signature, never read from a header.
- The `.env` file, key files and `.self/` are gitignored. `npm run secret-scan` checks the tree and all history.
- The server refuses to start on mainnet with missing keys, wrong-decimals assets, example data, or a simulated registry.
- The upstream payer signs only Syra's plain Base USDC offer, under per-call, per-route and daily caps.
- Logs hold method, path, status, duration and settlement hashes. No headers, queries, keys or nullifiers.

Everything served is data and heuristics, not advice.

## License

MIT for this repo. The `@selfxyz/agent-sdk` dependency is BUSL-1.1 under its own terms.
