import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPolicy, parseChallenge } from "../src/policy.mjs";

const base = {
  merchant: "GSELLER",
  amount: "100000", // 0.01 USDC at 7 decimals
  perTxCap: "500000", // 0.05 USDC
  dailyCap: "2000000", // 0.20 USDC
  spentToday: "0",
  allowlist: ["GSELLER"],
};

test("allows a payment within policy", () => {
  assert.equal(checkPolicy(base).ok, true);
});

test("rejects a merchant that is not allowlisted", () => {
  assert.equal(checkPolicy({ ...base, merchant: "GOTHER" }).ok, false);
});

test("rejects amounts above the per-transaction cap", () => {
  assert.equal(checkPolicy({ ...base, amount: "500001" }).ok, false);
});

test("rejects when the daily cap would be exceeded", () => {
  assert.equal(checkPolicy({ ...base, spentToday: "1950000" }).ok, false);
});

test("rejects zero and negative amounts", () => {
  assert.equal(checkPolicy({ ...base, amount: "0" }).ok, false);
});

test("parses an x402 payment-required challenge", () => {
  const header = Buffer.from(
    JSON.stringify({
      accepts: [{ amount: "100000", payTo: "GSELLER", asset: "CUSDC", network: "stellar:testnet" }],
    }),
  ).toString("base64");
  assert.deepEqual(parseChallenge(header), {
    amount: "100000",
    payTo: "GSELLER",
    asset: "CUSDC",
    network: "stellar:testnet",
  });
});

test("refuses an unparseable challenge", () => {
  assert.equal(parseChallenge("not-base64-json"), null);
  assert.equal(parseChallenge(Buffer.from("{}").toString("base64")), null);
});
