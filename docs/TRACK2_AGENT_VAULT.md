# Track 2, Agent Vault (optional, skip if short on time)

Runbook only. There is no Agent Vault code in this repo.

**Required by the track:** the agent signs in to or checks out on a regular website through Agent Vault (submit the site); at least one x402 payment through Celo's facilitator by the Agent Vault wallet; a spending limit shown being hit; the agent never sees the card or password; an ERC-8004 identity; the same X post.

**Why our gateway is not the target:** per the usebuy docs, Agent Vault's `pay_request` pays routes on `gateway.usebuy.ai` and `usebuy.ai` VM routes, not arbitrary sellers, unless listed.

**Cheap path, by hand, screen recorded:**

1. Read https://docs.agentvault.io/ and create a vault yourself.
2. Sign in to a site through the vault proxy. Show that the agent sees no password.
3. Set a low agent limit.
4. Pay one `buy` route from the vault wallet. Save the tx hash.
5. Try a payment over the limit. Show the refusal.

UNVERIFIED: whether a manual demo satisfies "integration central". Do not let this delay Track 3.
