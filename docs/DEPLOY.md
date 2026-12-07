# Deploy on Render

Quickest: in Render choose New, Blueprint, pick this repo ([render.yaml](../render.yaml)) and type the secret values when asked. If `ERC8004_AGENT_ID` or `SELF_AGENT_ID` are not known yet, leave them empty. Manual settings follow.

Use one Render **web service**. Replay protection, rate limits and quota live in memory, so do not scale past one instance. Serverless hosts such as Vercel run many short-lived processes and would weaken all three.

| Setting | Value |
| --- | --- |
| Runtime | Node 22 |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/health` |
| Instances | 1 |

Set every variable yourself in the Render dashboard. Never commit them.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `NETWORK` | `mainnet` |
| `PUBLIC_BASE_URL` | the https URL of the service |
| `SELLER_PAY_TO` | seller wallet address (address only, no key) |
| `X402_API_KEY` | from https://x402.celo.org |
| `QUOTA_SALT` | a long random string. Keep it stable |
| `ATTRIBUTION_CODE` | not read by the server, only by the register script |
| `UPSTREAM_MODE` | `live`, after the probe passed |
| `UPSTREAM_PAYER_PRIVATE_KEY` | small dedicated Base wallet, a few dollars at most |
| `ALLOW_UPSTREAM_SPEND` | `1` for live |
| `ERC8004_AGENT_ID`, `SELF_AGENT_ID` | after registration |
| `RECEIPTS_FROM_BLOCK` | a Celo block just before the first payment. `/v1/receipts` is then rebuilt from the chain after every restart or sleep (free hosts sleep and lose memory) |

`PORT` is set by Render. Do not put `AGENT_PRIVATE_KEY`, `BUYER_PRIVATE_KEY` or the Self agent keys on the server.

**Example data on mainnet:** the server refuses to charge for fixture data unless `ALLOW_FIXTURE_ON_MAINNET=1`. Use `live` for anything a real user pays for.

**Receipts after a restart:** without a disk, counters and receipts are in memory. Set `RECEIPTS_FROM_BLOCK` and the gateway reads settled x402 payments to PayTo from Celo (only transfers made with an EIP-3009 authorization, which is how x402 settles), so `/v1/receipts` is never empty after a restart. These rows have no Self agent or route, because the chain does not record them.

**Quota persistence:** the free disk is ephemeral. Attach a persistent disk and set `QUOTA_STORE=file` and `QUOTA_FILE=/your-mount/quota.json` to keep counts. Free services also sleep, which is a bad look during judging: use a paid instance until 11 Dec.

**Check after deploy:**

```bash
curl -s https://syra-passport-gate.onrender.com/health
```

```bash
curl -s https://syra-passport-gate.onrender.com/v1/info
```

```bash
curl -s https://syra-passport-gate.onrender.com/agent.json
```

`/v1/info` must show `eip155:42220`, `paymentsEnabled: true`, `fakeRegistry: false`, `upstreamMode: live`.
