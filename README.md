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
      (7/7 policy tests pass)
- [x] Soroban contract source (`contracts/tasktill`) implementing the policy
- [x] Contract compiled 2026-12-22 with Stellar CLI 30.0.1 + Rust 1.100.1,
      `wasm32v1-none` target: `tasktill.wasm` 8,918 bytes, wasm hash
      `b8610064267ea47062859e5ac3ee3ea34d9f3512f4fe994d9bacf3c4bcec2ec1`,
      12 exported functions
- [x] Testnet identities created and funded via friendbot (2026-12-22):
      owner `GC4ZPCU534EGCIZQ6OEITXEES6JTZKRNT6KJ3YEOZRQDDDK2V75LW75M`,
      agent `GA422CL7356SNXVYEHVH45VS7VRKESK6FCSAP3ILTVXXJLOD5UOTAQUV`,
      merchant `GBC6KH5PYR45QNON5M7O4W2KWKXZHBOWI5SZZRC22INQUCJXSEQPWGUM`
- [x] Contract deployed to Stellar testnet 2026-12-22:
      contract ID `CBUBNTEUGHMSTB5SIBL55PKZMNRZDXY2KN5JJ2CHKQB4DDPIXJ63X5GS`
      ([explorer](https://stellar.expert/explorer/testnet/contract/CBUBNTEUGHMSTB5SIBL55PKZMNRZDXY2KN5JJ2CHKQB4DDPIXJ63X5GS)).
      Demo flow executed on-chain: `init` (per-tx cap 0.5, daily cap 2.0) →
      `set_allowlist([merchant])` → `create_envelope` id 0 (cap 1.0,
      expiry +7d, purpose hash of "tasktill-demo: pay for one API data call")
      → `authorize_envelope_spend(0, merchant, 0.1)` by the agent returned
      `true` (tx `87dc27aef163c2ee0ab415e18e410887b380c8e6bbd4391238b326d5f930d336`)
      → `record_receipt` id 0 bound to that authorize tx hash
      (tx `dd6bfbc69596aa16efcff84fa12513ca1718dde0085ec65ff11465defc5c4e01`).
      Full hashes in `deploy-testnet-result.json`; reproduce with
      `node agent/scripts/deploy-testnet.mjs` (Node SDK path — the Stellar
      CLI HTTP client cannot traverse this build machine's egress proxy,
      and the wasm-upload rent fee exceeds the uint32 tx fee cap, so the
      upload goes inside a fee-bump envelope per CAP-0066)
- [ ] End-to-end x402 payment on testnet with a real settlement transaction
      hash (the receipt above binds the on-chain authorize tx; x402
      settlement is not wired yet — not simulated, just not done)
- [ ] Demo UI / video (optional for this hackathon)

Amounts in examples are testnet only. Never put a secret key in this repo;
see `.env.example`.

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

Deployed on testnet 2026-12-22 — contract ID and transaction hashes are in
the Status section above and in `deploy-testnet-result.json`.

## License

MIT
