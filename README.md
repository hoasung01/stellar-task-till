# TaskTill — task-scoped budget envelopes for AI agents on Stellar

**Give an AI agent a wallet it cannot overspend.**

TaskTill lets an AI agent pay for APIs per request with
[x402 on Stellar](https://developers.stellar.org/docs/build/agentic-payments/x402),
but every payment must first pass a spending policy enforced by a Soroban
contract: a per-transaction cap, a daily cap, and a merchant allowlist owned
by a human. Approved payments are recorded on-chain as receipts, so the owner
can audit exactly what the agent bought, from whom, and for how much.

The twist is **task-scoped budget envelopes**: instead of funding the agent,
the owner funds one job — a merchant, a budget cap, an expiry, and a hash of
the task purpose. The agent can spend only inside that envelope, unspent
budget expires with the task, and every receipt is bound to the job it paid
for. A compromised agent's blast radius is one envelope, not the wallet.

Built for **Stellar Hacks: Full Orbit** (DoraHacks, Dec 2026).

## Who it is for

- Teams running AI agents that need paid data/APIs but cannot hand an agent an
  unrestricted wallet.
- API sellers who want per-request micropayments without accounts or API keys.

## How it works

1. The owner deploys the `tasktill` Soroban contract and sets the policy:
   agent address, per-transaction cap, daily cap, allowlisted merchants.
2. The agent receives a task and finds an x402-protected API. It reads the
   `402 Payment Required` challenge (price, asset, recipient) **before** paying.
3. The agent asks the contract `authorize_spend(merchant, amount)`. The
   contract checks the allowlist and both caps, and reserves the amount
   against today's budget. If any check fails, nothing is signed.
4. Only then does the agent sign the Soroban authorization entry and retry the
   request with payment attached (`@x402/stellar` + `@x402/fetch`).
5. The settlement transaction hash is written back to the contract as a
   receipt, giving an on-chain audit trail.

## Status (honest)

- [x] Repository scaffold, policy model, and agent-side policy checks with tests
- [x] Soroban contract source (`contracts/tasktill`) implementing the policy
- [ ] Contract built and deployed to Stellar testnet (contract ID will be
      recorded here once deployed — not yet)
- [ ] End-to-end x402 payment on testnet with a real transaction hash
- [ ] Demo UI / video (optional for this hackathon)

Nothing in this repo has been deployed yet. Amounts in examples are testnet
only. Never put a secret key in this repo; see `.env.example`.

## Repository layout

```
contracts/tasktill/   Soroban (Rust) spending-policy contract
agent/                TypeScript agent: policy check + x402 payment client
docs/                 Architecture and build plan
scripts/              Setup helpers (pinned tool versions)
```

## Toolchain (pinned)

- Stellar CLI **30.0.1** (`stellar --version`)
- Soroban SDK 30.0.0, Rust 1.91, `wasm32v1-none` target
- Node.js 22+ (the x402 Stellar packages need it)

## Quick start (agent policy tests, no network needed)

```bash
cd agent
npm test
```

## Contract build (once the toolchain is installed)

```bash
stellar contract build --manifest-path contracts/tasktill/Cargo.toml
```

Deployment and testnet payment steps will be documented here with the real
contract ID and transaction hashes as soon as they exist.

## License

MIT
