# Syra Passport Gate

**Machine Money for Agents, for agents with a real human behind them.**

A Celo x402 gateway that sells Syra intelligence only to agents backed by a real, unique human. Every human gets a free daily allowance that all of their agents share. After that, agents pay per call in stablecoins on Celo. An agent with no human proof is turned away before it even sees a price.

Built for *Agents Open for Business* (Loops House x Celo), **Track 3: Self Agent ID, Verified Agent Payments**. All code in this repo was written after 20 Nov 2026 for this hackathon. It is a new, Celo-only codebase and shares no code with Syra's private main repo.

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
| `SelfAgentVerifier` configuration | [src/gate/verifier.ts#L38](src/gate/verifier.ts#L38) |
| The check that runs before anything is served or priced | [src/gate/selfGate.ts#L73](src/gate/selfGate.ts#L73) |
| Registry read of the human's nullifier | [src/gate/verifier.ts#L83](src/gate/verifier.ts#L83) |
| Gate placed ahead of quota and paywall | [src/app.ts#L76](src/app.ts#L76) |
| Free call or price, decided per human | [src/routes/serve.ts#L24](src/routes/serve.ts#L24) |
| Nullifier hidden behind a keyed hash | [src/gate/quota.ts#L9](src/gate/quota.ts#L9) |
| Shared allowance, safe under parallel calls | [src/gate/quota.ts#L101](src/gate/quota.ts#L101) |
| Every attempt signed again, including the paid retry | [src/client/passportClient.ts#L16](src/client/passportClient.ts#L16) |

Three things we found while integrating SDK 0.3.1, which may help other builders:

1. **`sybilLimit(0)` returns `nullifier = 0n`.** The verifier skips the sybil reads when the limit is off, so grouping by the returned nullifier would put every human in one bucket. We read `getHumanNullifier` from the registry ourselves and refuse a zero.
2. **`wrapFetchWithPayment(agent.fetch.bind(agent), client)` throws.** The x402 client passes a `Request`; `SelfAgent.fetch` expects a URL string. Our adapter unpacks it and re-signs.
3. **Replay protection compares signature text.** One signature has several valid encodings, so we accept only the form the SDK emits ([src/gate/selfGate.ts#L31](src/gate/selfGate.ts#L31)).

## Endpoints

| Endpoint | Price after free calls | Returns |
| --- | --- | --- |
| `GET /v1/lp/pools?sort=&quote=&minTvl=&limit=` | $0.05 | Meteora LP pools with fee APR, TVL, risk band, and a 0-100 `lpScore` with a `scoreInputs` receipt |
| `GET /v1/token/check?mint=` | $0.03 | One SAFE / CAUTION / AVOID verdict with reasons |
| `GET /` | free | Landing page in a browser, with a live rejection demo. Other clients are redirected to `/v1/info` |
| `GET /v1/info` | free | Prices, network, payTo, quota, Self policy |
| `GET /agent.json` | free | ERC-8004 registration file |
| `GET /health` | free | Liveness |

`sort`: apr, tvl, volume, fees. `quote`: all, sol, usdc. `limit`: 1 to 100.

Unsigned request:

```bash
curl -s https://YOUR-GATEWAY/v1/lp/pools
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

Codes: `NO_HEADERS`, `BAD_SIGNATURE`, `NOT_REGISTERED`, `PROOF_EXPIRED`, `REPLAY`, `TIMESTAMP`, `OTHER`. All are 403, missing headers included, so an agent has one status and one shape to handle. A registry or facilitator that cannot be reached is 503 and rate limits are 429.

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

Response headers: `X-Passport-Agent-Id`, `X-Passport-Human-Quota-Remaining`, and `payment-response` (with the settlement tx hash) on paid calls.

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
        "GATEWAY_URL": "https://YOUR-GATEWAY",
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

Follow [docs/DEPLOY.md](docs/DEPLOY.md) and [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md). Self needs a real passport on mainnet.

```bash
ALLOW_MAINNET_E2E=1 CONFIRM_MAINNET=yes npm run e2e:mainnet
```

## Checks

```bash
npm ci && npm run verify
```

Tests run offline with the real SDK verifier, the real x402 client and server, a fake registry and a fake facilitator.

## Honest limitations

- Replay protection, rate limits and the upstream budget live in one process's memory. Run one instance. A restart clears them, and signatures made before the restart are refused.
- Render's free disk is ephemeral: free calls reset when the service restarts or sleeps, unless `QUOTA_STORE=file` points at a persistent disk.
- Self status is cached for up to one minute, so a revoked agent can keep working that long.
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
