# For judges

Syra Passport Gate, **Track 3: Self Agent ID, Verified Agent Payments**. One page with every claim and where to check it.

**In one line:** Syra intelligence for AI agents, sold on Celo over x402, only to agents with a fresh Self Agent ID human proof. Each human gets one free daily allowance shared by all of their agents, a daily cap on paid calls, and a reputation vote that counts once.

## Proof on Celo mainnet

| What | Link |
| --- | --- |
| Live gateway | `https://syra-passport-gate.onrender.com` |
| Live counters and receipts | `https://syra-passport-gate.onrender.com/v1/stats`, `https://syra-passport-gate.onrender.com/v1/receipts` |
| Self Agent ID (Celo mainnet) | `296` and `297`, check at `https://agent-api.self.xyz/api/agent/info/42220/296` |
| ERC-8004 identity | `10313` on 8004scan, registration file at `https://syra-passport-gate.onrender.com/agent.json` |
| x402 payment on Celo | [`0x398ec6f0b914b47f256ca83357b8d98727d59bdea79d230427a30f68bc3173e2`](https://celoscan.io/tx/0x398ec6f0b914b47f256ca83357b8d98727d59bdea79d230427a30f68bc3173e2) |
| PayTo (registered with Loops) | `0x532f967b02f2Cb4021fBf9a24f641caE81bE3C31` |
| Attribution tag on our own transactions | `npm run verify:tag -- 0x34d1cac836ab3e61b353100d79627350209aa4b8ad028aa46ba8dbd186074a7b` |
| Independent user and job done | `{{USER_NAME}}`: `{{JOB}}` (see README) |
| Human-backed rating | `{{FEEDBACK_TX}}`, summary at `https://syra-passport-gate.onrender.com/v1/reputation` |
| Demo video, X post | `{{DEMO_URL}}`, `{{X_POST_URL}}` |

Anything still in `{{braces}}` was not done. We would rather leave a blank than claim it.

## Whose wallets are whose

Honest split, so judges can tell our own activity from real use.

| Wallet or agent | Whose | Role |
| --- | --- | --- |
| `0x532f967b02f2Cb4021fBf9a24f641caE81bE3C31` | Team | Seller, receives x402 payments |
| `0x532f967b02f2Cb4021fBf9a24f641caE81bE3C31` (same wallet) | Team | Owns the ERC-8004 identity, sends the tagged transactions |
| Self agents `296` (`0x68f9f4C80c912B6e9AbFdfa4114683A0B2FC6B41`) and `297` (`0xecDdd202F9c6De1283cc2A83F3aEBBf4aA584499`) | Team (one person, verified with a national ID card in the Self app) | Demo: two agents of one person share one allowance |
| `0xE16ca5414635603FCD9698b030839869dFA75692` | Team | Demo buyer. Its payments show the flow; they are not independent use |
| `{{OUTSIDE_AGENT}}` | Outside the team | Independent user, if any. Left blank if none |

## Try it in 30 seconds

```bash
curl -si https://syra-passport-gate.onrender.com/v1/lp/pools          # 403 agent_not_verified, no price
curl -s  https://syra-passport-gate.onrender.com/v1/info | jq .selfVerification
curl -s  https://syra-passport-gate.onrender.com/v1/stats
```

One command, no keys or funds: `npm ci && npm run judge -- https://syra-passport-gate.onrender.com` (drop the URL to run only the offline flow). Or `npm run demo:local` runs the real gate, quota, paywall and Self SDK signature checks with a simulated registry.

## Rubric map

### Quality of integration (30%)

Self Agent ID decides every outcome. Remove it and nothing is served, priced or limited.

| Requirement | Where |
| --- | --- |
| Self check before anything is served or priced | [src/gate/selfGate.ts](src/gate/selfGate.ts), placed first in [src/app.ts](src/app.ts) |
| Human nullifier read from the registry (SDK 0.3.1 returns 0 with `sybilLimit(0)`) | [src/gate/verifier.ts](src/gate/verifier.ts) |
| Fresh proof only, 30-day expiry warning header | SDK check plus [src/gate/selfGate.ts](src/gate/selfGate.ts) |
| Optional OFAC policy that fails closed (the SDK fails open on a read error) | [src/gate/selfGate.ts](src/gate/selfGate.ts) |
| Replay guard on canonical signatures, re-signed paid retry | [src/gate/selfGate.ts](src/gate/selfGate.ts), [src/client/passportClient.ts](src/client/passportClient.ts) |
| x402 on Celo with explicit USDC/USDT assets, refusal on unknown routes | [src/pay/x402.ts](src/pay/x402.ts) |
| ERC-8004 registration file, register script with attribution tag | [src/routes/agentJson.ts](src/routes/agentJson.ts), [scripts/register-erc8004.ts](scripts/register-erc8004.ts) |
| 102 offline tests with the real SDK verifier and real x402 client/server | `npm run verify`, CI on every push |

### Innovation and value (30%)

Per-human free tiers exist elsewhere (World AgentKit at Exa: monthly, on World Chain). What this gateway adds on Celo:

1. **One human, one allowance, visible.** Free calls a day per human across all agents, with the remaining count in every response.
2. **One human, one spend cap.** A daily cap on paid calls per human, enforced before any price, so a runaway agent cannot drain its owner.
3. **One human, one vote.** ERC-8004 ratings that carry the x402 payment as `proofOfPayment`, counted only from Self agents with a fresh proof and averaged per human. A 2026 study of the registry found almost no feedback with a payment proof and mostly sybil raters.
4. **Real data with existing demand.** Syra's Solana LP pool scoring and token checks, the same data Syra already sells over x402 on other chains. Passport Gate is Syra's first Celo product.

### Named user and real job (25%) and real use (15%)

See the proof table. The gateway counts every outcome in `/v1/stats` and lists every settlement in `/v1/receipts`, so usage claims can be checked rather than trusted.

## Honest limits

- One instance, in-memory replay and rate limits. Counters and quotas survive restarts only with a persistent disk.
- The LP score is a heuristic. Everything served is data and heuristics, not advice.
- Open questions are in [docs/UNVERIFIED.md](docs/UNVERIFIED.md).
