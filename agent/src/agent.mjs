// TaskTill agent entry point (scaffold).
//
// Flow: read the x402 challenge -> check local policy mirror -> ask the
// Soroban contract to authorize_spend -> only then sign and pay via
// @x402/fetch -> record the settlement tx hash as an on-chain receipt.
//
// The on-chain authorization and payment steps are wired up in the MVP
// milestone; until then this file refuses to pay anything.

import { checkPolicy, parseChallenge } from "./policy.mjs";

export async function quote(url) {
  const res = await fetch(url);
  if (res.status !== 402) return { status: res.status, challenge: null };
  return { status: 402, challenge: parseChallenge(res.headers.get("payment-required") ?? "") };
}

export function decide(challenge, policy) {
  if (!challenge) return { ok: false, reason: "unparseable payment challenge" };
  if (challenge.network !== "stellar:testnet") {
    return { ok: false, reason: `unexpected network: ${challenge.network}` };
  }
  return checkPolicy({ merchant: challenge.payTo, amount: challenge.amount, ...policy });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log("TaskTill agent scaffold: payment path not wired yet (see README status).");
}
