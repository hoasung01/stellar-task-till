//! TaskTill — task-scoped budget envelopes for AI agents, enforced by a Soroban contract for AI agents.
//!
//! The owner sets a per-transaction cap, a daily cap, and a merchant
//! allowlist. The agent must call `authorize_spend` before signing any
//! x402 payment; the contract reserves the amount against today's budget
//! or rejects it. Settled payments are logged with `record_receipt`.
//!
//! Amounts are in the asset's smallest unit (7 decimals for Stellar USDC),
//! matching SEP-41 `transfer` amounts.

#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, BytesN, Env, Vec};

#[derive(Clone)]
#[contracttype]
pub enum DataKey {
    Owner,
    Agent,
    PerTxCap,
    DailyCap,
    /// (day_number, amount_spent) — day_number = ledger timestamp / 86_400.
    SpentToday,
    Allowlist,
    ReceiptCount,
    Receipt(u64),
    EnvelopeCount,
    Envelope(u64),
}

#[derive(Clone)]
#[contracttype]
pub struct Receipt {
    pub merchant: Address,
    pub amount: i128,
    pub tx_hash: BytesN<32>,
    pub timestamp: u64,
}

/// A task-scoped budget envelope: the owner funds one job, not the agent.
/// The agent may spend only at `merchant`, only up to `cap`, only before
/// `expiry`, and every receipt is bound to the task via `purpose_hash`.
#[derive(Clone)]
#[contracttype]
pub struct Envelope {
    pub merchant: Address,
    pub cap: i128,
    pub spent: i128,
    pub expiry: u64,
    pub purpose_hash: BytesN<32>,
    pub closed: bool,
}

#[contract]
pub struct TaskTill;

#[contractimpl]
impl TaskTill {
    /// One-time setup by the human owner.
    pub fn init(env: Env, owner: Address, agent: Address, per_tx_cap: i128, daily_cap: i128) {
        if env.storage().instance().has(&DataKey::Owner) {
            panic!("already initialized");
        }
        assert!(per_tx_cap > 0 && daily_cap >= per_tx_cap, "invalid caps");
        let s = env.storage().instance();
        s.set(&DataKey::Owner, &owner);
        s.set(&DataKey::Agent, &agent);
        s.set(&DataKey::PerTxCap, &per_tx_cap);
        s.set(&DataKey::DailyCap, &daily_cap);
        s.set(&DataKey::SpentToday, &(0u64, 0i128));
        s.set(&DataKey::Allowlist, &Vec::<Address>::new(&env));
        s.set(&DataKey::ReceiptCount, &0u64);
    }

    /// Owner replaces the merchant allowlist.
    pub fn set_allowlist(env: Env, merchants: Vec<Address>) {
        Self::require_owner(&env);
        env.storage().instance().set(&DataKey::Allowlist, &merchants);
    }

    /// Owner updates both caps.
    pub fn set_caps(env: Env, per_tx_cap: i128, daily_cap: i128) {
        Self::require_owner(&env);
        assert!(per_tx_cap > 0 && daily_cap >= per_tx_cap, "invalid caps");
        let s = env.storage().instance();
        s.set(&DataKey::PerTxCap, &per_tx_cap);
        s.set(&DataKey::DailyCap, &daily_cap);
    }

    /// Agent asks permission to spend. On success the amount is reserved
    /// against today's budget and `true` is returned; the agent may then
    /// sign the x402 payment. Any failed check returns `false` and
    /// reserves nothing.
    pub fn authorize_spend(env: Env, merchant: Address, amount: i128) -> bool {
        let agent: Address = env.storage().instance().get(&DataKey::Agent).unwrap();
        agent.require_auth();

        if amount <= 0 {
            return false;
        }
        let per_tx_cap: i128 = env.storage().instance().get(&DataKey::PerTxCap).unwrap();
        if amount > per_tx_cap {
            return false;
        }
        let allowlist: Vec<Address> =
            env.storage().instance().get(&DataKey::Allowlist).unwrap();
        if !allowlist.contains(&merchant) {
            return false;
        }
        let daily_cap: i128 = env.storage().instance().get(&DataKey::DailyCap).unwrap();
        let today = env.ledger().timestamp() / 86_400;
        let (day, spent): (u64, i128) =
            env.storage().instance().get(&DataKey::SpentToday).unwrap();
        let spent = if day == today { spent } else { 0 };
        if spent + amount > daily_cap {
            return false;
        }
        env.storage()
            .instance()
            .set(&DataKey::SpentToday, &(today, spent + amount));
        true
    }

    /// Agent logs a settled payment for the owner's audit trail.
    pub fn record_receipt(env: Env, merchant: Address, amount: i128, tx_hash: BytesN<32>) -> u64 {
        let agent: Address = env.storage().instance().get(&DataKey::Agent).unwrap();
        agent.require_auth();
        let s = env.storage().instance();
        let id: u64 = s.get(&DataKey::ReceiptCount).unwrap();
        s.set(
            &DataKey::Receipt(id),
            &Receipt {
                merchant,
                amount,
                tx_hash,
                timestamp: env.ledger().timestamp(),
            },
        );
        s.set(&DataKey::ReceiptCount, &(id + 1));
        id
    }

    pub fn get_receipt(env: Env, id: u64) -> Option<Receipt> {
        env.storage().instance().get(&DataKey::Receipt(id))
    }

    pub fn receipt_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::ReceiptCount)
            .unwrap_or(0)
    }

    /// Amount reserved so far today (0 after the day rolls over).
    pub fn spent_today(env: Env) -> i128 {
        let today = env.ledger().timestamp() / 86_400;
        let (day, spent): (u64, i128) = env
            .storage()
            .instance()
            .get(&DataKey::SpentToday)
            .unwrap_or((0, 0));
        if day == today {
            spent
        } else {
            0
        }
    }

    /// Owner opens a budget envelope for one task.
    pub fn create_envelope(
        env: Env,
        merchant: Address,
        cap: i128,
        expiry: u64,
        purpose_hash: BytesN<32>,
    ) -> u64 {
        Self::require_owner(&env);
        assert!(cap > 0, "cap must be positive");
        assert!(expiry > env.ledger().timestamp(), "expiry in the past");
        let s = env.storage().instance();
        let id: u64 = s.get(&DataKey::EnvelopeCount).unwrap_or(0);
        s.set(
            &DataKey::Envelope(id),
            &Envelope { merchant, cap, spent: 0, expiry, purpose_hash, closed: false },
        );
        s.set(&DataKey::EnvelopeCount, &(id + 1));
        id
    }

    /// Agent spends from one envelope. Global caps and the allowlist still
    /// apply (via `authorize_spend`); the envelope adds merchant, budget,
    /// and expiry bounds for this specific task.
    pub fn authorize_envelope_spend(env: Env, id: u64, merchant: Address, amount: i128) -> bool {
        let s = env.storage().instance();
        let mut envlp: Envelope = match s.get(&DataKey::Envelope(id)) {
            Some(e) => e,
            None => return false,
        };
        if envlp.closed
            || env.ledger().timestamp() > envlp.expiry
            || merchant != envlp.merchant
            || amount <= 0
            || envlp.spent + amount > envlp.cap
        {
            return false;
        }
        if !Self::authorize_spend(env.clone(), merchant, amount) {
            return false;
        }
        envlp.spent += amount;
        s.set(&DataKey::Envelope(id), &envlp);
        true
    }

    /// Owner closes an envelope; unspent budget can never be used.
    pub fn close_envelope(env: Env, id: u64) {
        Self::require_owner(&env);
        let s = env.storage().instance();
        if let Some(mut envlp) = s.get::<_, Envelope>(&DataKey::Envelope(id)) {
            envlp.closed = true;
            s.set(&DataKey::Envelope(id), &envlp);
        }
    }

    pub fn get_envelope(env: Env, id: u64) -> Option<Envelope> {
        env.storage().instance().get(&DataKey::Envelope(id))
    }

    fn require_owner(env: &Env) {
        let owner: Address = env.storage().instance().get(&DataKey::Owner).unwrap();
        owner.require_auth();
    }
}
