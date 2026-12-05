# Unverified items

Nothing here is relied on silently. Each row says what the code does until it is confirmed.

| Item | Status and what we do |
| --- | --- |
| Loops accepts a Self registry registration alone as the ERC-8004 identity | Unknown. We register both. Ask in t.me/celoagenthackathons |
| Attribution code issued at enrolment, and whether derived codes are credited | Enrol page needs login. Celo's BUILDERS.md says programs credit only the assigned code, so `ATTRIBUTION_CODE` must be the issued one |
| Free mainnet facilitator credits and the GitHub requirement | skill.md offers GitHub sign-in if the dashboard shows it; `/api/config` said `githubLinking: false` on 3 Dec. Check the dashboard |
| Facilitator cost per settlement | `/api/config` says gas at cost plus 0.3%, fallback 4000 micro-USD. Treated as about $0.004 |
| Full response schemas of `/defi/lp-scanner` and `/token/safety` | Only the 402 examples are known. Everything past the envelope is optional, and a wrong shape is a 502. Neither route appears in openapi.json on 3 Dec, though both answer live 402s. `npm run upstream:probe -- --both` prints the real field shape |
| Unit of `feeApr` (fraction or percent) | Unknown. The score ranks APR within a response, so it does not matter |
| `riskBand` values other than "medium" | low, medium, high assumed. Any other value is left out of the score |
| Whether `@x402/fetch` pays Syra's Base offer end to end | Syra's live API accepted the signed offer and answered only `insufficient_balance` for an empty test wallet. No funded payment made yet. `fixture` stays the default until the probe passes |
| `@syra-ai/x402-payer` fallback | Not implemented. Only needed if the probe fails |
| Celo facilitator settling for this seller | Both real facilitators (mainnet and Sepolia) answered only `insufficient_funds` for an empty test wallet, so the wire format is accepted. A settlement still needs `X402_API_KEY` and the testnet e2e |
| Self registration flow (`requestRegistration`, `exportKey`) | Written from the docs and SDK types. Not run: it needs a passport scan |
| ERC-8004 `register` and tag | Written from the Celo docs. Not sent. The dry run simulates it |
| Client IP behind Render | `trust proxy` is 1. If Render adds more hops, several clients may share one IP limit, so raise `IP_RATE_LIMIT_PER_MINUTE` |
| `buy curl` | `--max-amount` is in the usebuy docs. Not run here, and it must be installed separately |
| Sepolia explorer URL | `celo-sepolia.blockscout.com` is only printed as a convenience link |
| MCP entry in `/agent.json` | Our MCP is stdio, so there is no endpoint to list. Set `MCP_SERVICE_URL` if one is hosted |
| Agent Vault satisfying Track 2 | See TRACK2_AGENT_VAULT.md |
| ERC-8004 `giveFeedback` from a Self agent | ABI and arguments simulated against the live registries (below). Not sent: it needs a real paid call and a buyer outside the team |
| OFAC policy on mainnet | Tested with the simulated registry only. The credential struct comes from SDK 0.3.1 constants; no real agent with OFAC disclosure was read |
| `X-Passport-Proof-Warning` threshold | 30 days, from the SDK's `EXPIRY_WARNING_THRESHOLD_SECS` |

## Checked against live systems on 3 Dec 2026 (read-only)

- Self and ERC-8004 registries have code on Celo mainnet and Sepolia at the addresses used.
- USDC, USD₮ and Sepolia USDC report 6 decimals.
- `getHumanNullifier` on mainnet returns a value for real agents and 0 for unknown ones.
- The built server, on mainnet settings, rejected an unregistered key using the live Self registry.
- The mainnet facilitator's `/supported` lists `exact` on `eip155:42220` with these assets and EIP-712 domains.

## Checked against live systems on 5 Dec 2026 (read-only)

- ERC-8004 Reputation Registry on Celo mainnet (`0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`) and Sepolia (`0x8004B663056A597Dffe9eCcC1965A193B7388713`): `getIdentityRegistry()` returns the identity registry used here and `getVersion()` is 2.0.0. The ABI matches the verified implementation source on celo.blockscout.com.
- `giveFeedback` simulates successfully for an existing agent and reverts for an unknown one, on both networks. Nothing was sent.
- `createReputationReader` read a real mainnet agent's ratings and resolved its raters against the Self registry.
