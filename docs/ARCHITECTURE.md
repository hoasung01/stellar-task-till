# Architecture

## Problem

x402 lets an AI agent pay for an API request with no account and no API key:
the server replies `402 Payment Required`, the agent signs a Soroban
authorization entry for a SEP-41 token transfer, and retries with payment
attached. That is powerful — and exactly why handing an agent a raw wallet is
scary. A buggy or manipulated agent can drain it one micropayment at a time.

## TaskTill's answer

A Soroban contract sits between the agent and every payment:

- **Owner** (human) sets the policy: per-transaction cap, daily cap,
  merchant allowlist.
- **Agent** must call `authorize_spend(merchant, amount)` before signing.
  The contract checks all three rules and reserves the amount against
  today's budget atomically, so parallel requests cannot race past the cap.
- After settlement, the agent calls `record_receipt(merchant, amount,
  tx_hash)`, producing an on-chain audit trail the owner can verify on
  Stellar Expert.

On top of the global policy, the owner opens **task envelopes**
(`create_envelope`): one merchant, one budget, one expiry, one purpose hash.
`authorize_envelope_spend` checks the envelope *and* the global caps, so a
payment must satisfy both. Closing or expiring an envelope permanently
retires its unspent budget.

The agent also mirrors the policy locally (`agent/src/policy.mjs`) so it
never even attempts a payment the contract would reject, and it refuses any
challenge it cannot parse or that names an unexpected network.

## Why Stellar

- x402 on Stellar settles SEP-41 tokens (default USDC) with sponsored fees,
  so the agent needs no XLM for gas on the payment itself.
- Soroban authorization entries bind the signature to exactly one
  `transfer(from, to, amount)` call — a signed payment cannot be redirected
  or inflated.
- Testnet USDC and a public x402 demo endpoint make the whole flow
  reproducible by judges with no real funds.

## Build plan (Dec 2026)

1. Scaffold + policy model + tests (done at kickoff).
2. Build the contract with Stellar CLI 30.0.1, deploy to testnet, record the
   contract ID in the README.
3. Wire the agent: `authorize_spend` via Soroban RPC, then pay the Stellar
   x402 demo endpoint (0.01 testnet USDC), then `record_receipt`.
4. Negative demo: an over-cap or non-allowlisted payment is refused before
   signing — the moment that proves the product.
5. README run instructions verified from a fresh clone; optional demo video.

## Known limits (stated honestly)

- The daily window is UTC-day based (ledger timestamp / 86_400).
- Reservations are not refunded if a payment fails after authorization;
  a release path is future work.
- Testnet only for this hackathon; no mainnet funds, no audit.
