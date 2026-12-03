# Architecture

One Express process. See the diagram in the [README](../README.md#how-a-request-flows).

| Layer | File | Job |
| --- | --- | --- |
| Config | `src/config.ts` | zod-validated env. Refuses unsafe combinations at startup and reports names, never values |
| IP limit | `src/ipLimit.ts` | Stops floods of signed garbage before they reach the registry RPC |
| Gate | `src/gate/selfGate.ts` | Canonical signature check, SelfAgentVerifier, nullifier read, error mapping |
| Quota | `src/gate/quota.ts` | Per-human reserve, commit, release |
| Paywall | `src/pay/x402.ts` | `@x402/express` on Celo's facilitator, explicit asset objects |
| Upstream | `src/upstream/*` | fixture or live adapter, 60 s cache with request sharing, spend caps |
| Score | `src/score/lpScore.ts` | `LpScoreProvider` interface and the default heuristic |
| Client | `src/client/passportClient.ts` | Signs every attempt, pays within caps. Used by the demo and MCP |

## Decisions

- **403 for missing headers.** Self's own middleware answers 401. We use one status and one JSON shape for every "no verified human" outcome.
- **Gate before price.** The paywall sits behind the gate, so an unverified agent cannot learn the price or pay.
- **Validate before quota.** A bad query costs neither a free call nor a payment.
- **Paywall fails closed.** `@x402/express` calls `next()` for routes it does not recognise. We answer 500 instead. Routing is strict and case sensitive, and only GET is allowed, because Express maps HEAD onto GET handlers while the paywall prices GET only.
- **Nullifier read separately.** SDK 0.3.1 with `sybilLimit(0)` returns 0n. The extra read is cached for one minute and fails closed.
- **HMAC instead of sha256(nullifier + salt).** Same property, standard keyed construction.
- **Request-body bytes.** `express.raw` with inflation off, so the verified bytes are the received bytes.
- **Two Base offers upstream.** Syra's 402 lists a Circle Gateway batched offer before the plain USDC one on the same network and asset. The live adapter filters by EIP-712 domain name and timeout. A test signs against the 402 captured on 3 Dec 2026 and checks the signature.
- **Outages are 503.** Registry reads time out after 8 s (the SDK's RPC client can hang far longer). Facilitator outages are retryable and recover without a restart.
- **Second replay guard.** Only verified agents enter it, so throwaway keys cannot evict entries as they could from the SDK's 10,000-entry cache. Signatures older than the process are refused.
- **SDK status cache pruned.** SDK 0.3.1 never evicts it.
- **Budget split.** Free calls may use half of the daily upstream budget.
- **`ws` override.** `ethers` and `viem` pin a `ws` version with a published advisory; `package.json` overrides it.

## Money per call

| Route | Our price | Upstream price seen | Route cap | Facilitator (approx.) |
| --- | --- | --- | --- | --- |
| /v1/lp/pools | $0.05 | $0.02 | $0.03 | $0.004 |
| /v1/token/check | $0.03 | $0.01 | $0.02 | $0.004 |

Startup fails if a price does not cover its cap plus settlement.
