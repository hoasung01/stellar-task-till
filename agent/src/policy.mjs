// Agent-side mirror of the TaskTill contract policy.
// The contract is the source of truth; this check runs before any signing
// so a doomed payment never reaches the wallet. Amounts are integer
// smallest units (7 decimals for Stellar USDC), handled as BigInt.

export function checkPolicy({ merchant, amount, perTxCap, dailyCap, spentToday, allowlist }) {
  const amt = BigInt(amount);
  if (amt <= 0n) return { ok: false, reason: "amount must be positive" };
  if (!allowlist.includes(merchant)) return { ok: false, reason: "merchant not allowlisted" };
  if (amt > BigInt(perTxCap)) return { ok: false, reason: "above per-transaction cap" };
  if (BigInt(spentToday) + amt > BigInt(dailyCap)) {
    return { ok: false, reason: "above daily cap" };
  }
  return { ok: true, reason: "within policy" };
}

// Parse an x402 `payment-required` challenge header (base64 JSON) into the
// fields the policy check needs. Returns null if the shape is unexpected —
// the agent must refuse to pay anything it cannot parse.
export function parseChallenge(headerValue) {
  try {
    const decoded = JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
    const req = decoded.accepts?.[0];
    if (!req || typeof req.amount !== "string" || typeof req.payTo !== "string") return null;
    return { amount: req.amount, payTo: req.payTo, asset: req.asset, network: req.network };
  } catch {
    return null;
  }
}
