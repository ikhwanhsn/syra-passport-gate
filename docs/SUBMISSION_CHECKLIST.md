# Submission checklist (manual steps, UTC)

Deadline **Mon 7 Dec 2026 09:00 UTC**. Target submit **Sun 6 Dec 12:00 UTC**. Winners Fri 11 Dec.

## Thu 3 Dec

- [ ] **1. Public repo.** Target was ~16:00 UTC; do it now if late. Run `npm run secret-scan`, create a new PUBLIC GitHub repo (for example `syra-passport-gate`) and push. It must be public before enrolling. No keys. Your git author email becomes public with the commits.
- [ ] **2. Ask.** Follow @Celo and @CeloDevs. Join t.me/celoagenthackathons. Ask: does a Self-registry registration alone count as the ERC-8004 identity? Do derived codes (`codeFromRepo`) count?
- [ ] **3. Enrol** at https://www.loops.house/agents-open-for-business (login). Copy the attribution code **exactly as the Loops dashboard shows it** to `ATTRIBUTION_CODE`. The Loops page says a code you derive yourself (for example with `codeFromRepo`) is not credited, so do not use a derived one. Register the PayTo address (seller wallet): x402 settlements carry no tag. **Tags cannot be added later, so do this before step 6.**

## Fri 4 Dec

- [ ] **4. Wallets.** Seller/agent wallet (`SELLER_PAY_TO`, `AGENT_PRIVATE_KEY`, owns the ERC-8004 NFT) and a separate buyer wallet. Faucets on the Loops page (open until 7 Dec, UI had errors for some): CELO code `PM2M4C` (0.25 per claim), USD₮ code `QXO4ND` (0.10 per claim, third character is the letter O). For live upstream, fund a small dedicated Base wallet with a few dollars of USDC.
- [ ] **5. Facilitator key.** https://x402.celo.org, connect, create the API key (sign, no gas). Take GitHub sign-in if offered: it cannot be added to that key later. Set `X402_API_KEY` yourself.
- [ ] **6. Deploy first, then ERC-8004.** The register script needs a live `/agent.json`, so do step 8 before this one. Dry run `npm run register:erc8004`, then:
  `CONFIRM_MAINNET=yes npm run register:erc8004 -- --send`
  Set `ERC8004_AGENT_ID`, redeploy, check https://8004scan.io.
- [ ] **7. Self Agent ID, mainnet.** Real passport in a [supported country](https://docs.self.xyz/docs/self-enterprise/reference/supported-countries/).
  `NETWORK=mainnet CONFIRM_MAINNET=yes npm run register:self -- --label a`, then `--label b` (same person). Copy the keys from `.self/` to your local `.env` yourself. Set `SELF_AGENT_ID` on the server. Check `https://agent-api.self.xyz/api/agent/info/42220/<agentId>`.
- [ ] **8. Render** ([DEPLOY.md](DEPLOY.md)). Set env vars yourself. Check `/health`, `/v1/info`, `/agent.json`.
- [ ] **9. Probe** (about $0.03): `ALLOW_UPSTREAM_SPEND=1 npm run upstream:probe -- --both`. Compare the shape with UNVERIFIED.md before switching to `live`.

## Sat 5 Dec

- [ ] **10. Named user.** Fill `{{USER_NAME}}`, `{{JOB}}`, `{{SAVINGS}}` in README with a real person and a real job. Do not invent.
- [ ] **11. Independent paying users.** Wallets outside the team, not funded by you. Ask in the Celo Telegram and Self's Discord. Other teams' agents count if they have their own ERC-8004 identity. Open a "List your service" issue in `celo-org/buy-skill`. Never self-trade or fund friends' wallets.
- [ ] **11b. Human-backed rating.** Ask that independent agent to rate the call it paid for: `npm run feedback -- --tx=<its settlement tx> --value=<0-100>`, then `--send` from its own Self agent key (a little CELO for gas). Check `/v1/reputation`. Never rate your own gateway: the registry refuses owner ratings, and a team wallet would not be independent anyway.
- [ ] **12. Mainnet e2e, then record** ([DEMO_SCRIPT.md](DEMO_SCRIPT.md)): `ALLOW_MAINNET_E2E=1 CONFIRM_MAINNET=yes npm run e2e:mainnet`. It uses the day's free calls, so record on the next UTC day or with the remaining quota in mind. Upload to X or YouTube.
- [ ] **13. X post** ([X_POST.md](X_POST.md)): clip, repo link, @selfxyz and @Celo. Decide the account.

## Sun 6 Dec, by 12:00

- [ ] **14. Submit on Loops:**
  - [ ] repo link (open it logged out)
  - [ ] Self agentId (mainnet)
  - [ ] x402 payment tx hash
  - [ ] PayTo address
  - [ ] file and line of the check: the `verifier.verify` line in `src/gate/selfGate.ts`, and `SelfAgentVerifier.create()` in `src/gate/verifier.ts` (pin the links to a commit)
  - [ ] ERC-8004 agentId
  - [ ] `/v1/stats`, `/v1/receipts` and `/v1/reputation` links on the deployed URL
  - [ ] Paste the proof links into [JUDGES.md](../JUDGES.md)
  - [ ] X post link and demo link

## Until Fri 11 Dec

- [ ] **15.** Keep the service up and the repo public.
