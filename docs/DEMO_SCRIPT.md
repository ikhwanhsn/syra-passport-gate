# 90-second demo

The Self track requires the demo to show: an unverified agent turned away, a verified agent paying, and two agents of one person sharing one limit. All three are in the shots below. Keep it under 3 minutes and put chapters in the description (0:10 rejection, 0:30 shared limit, 0:55 payment, 1:05 Celoscan).

Record a terminal at large font plus a browser. Use the mainnet gateway. Before recording, pick a UTC day on which the human still has all free calls.

```bash
npm run demo
```

| Time | Shot | Voice | On-screen text |
| --- | --- | --- | --- |
| 0:00 | Title card | "Agents can pay. But who is behind them? Anyone can spin up a thousand." | One human. Many agents. One limit. |
| 0:10 | Terminal, step 1: unsigned | "No identity. Turned away, with the reason." | 403 NO_HEADERS |
| 0:18 | Terminal, step 2: stranger's key | "Signed, but no human proof. Still turned away, and it never even sees a price." | 403 NOT_REGISTERED |
| 0:30 | Terminal, step 3: agent A, then B | "Agent A is verified with Self Agent ID. Free call. Agent B is a different agent of the same person. Watch the counter." | 2 → 1 → 0. Same human, same limit |
| 0:48 | Terminal, step 4 | "Allowance spent. Both agents get a price." | 402 |
| 0:55 | Terminal, step 6 with `--pay` | "Agent A pays with x402 through Celo's facilitator. The retry is signed again, so a replay would fail." | Paid, data returned |
| 1:05 | Celoscan, the tx | "Settled on Celo." | tx hash |
| 1:12 | `src/gate/selfGate.ts` at the verify call | "This one check decides who is served." | SelfAgentVerifier |
| 1:18 | Browser, `/v1/stats` and `/v1/receipts` on the live gateway | "Every outcome is counted in public, and every payment links to Celo." | Live stats |
| 1:22 | Claude calling `lp_pools` over MCP | "And any MCP client can use it." | MCP |
| 1:26 | End card | "Syra. Machine Money for Agents." | Syra Passport Gate, repo name |

For the paid take:

```bash
ALLOW_DEMO_SPEND=1 CONFIRM_MAINNET=yes npm run demo -- --pay
```

Do not show: `.env`, key files, any dashboard key, passport data. Do not claim performance, returns or user numbers.

The payment in this take comes from your own buyer wallet. It shows the flow; it is not an independent user.
