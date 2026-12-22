#!/usr/bin/env node
// TaskTill deploy + demo flow on Stellar testnet via @stellar/stellar-sdk.
// Why not the Stellar CLI: its HTTP client cannot traverse this machine's
// egress proxy (instant "client error (Connect)"), while Node honors the
// proxy env. Secrets are read from ~/.config/stellar/identity/*.toml at
// runtime and never printed or written anywhere.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import {
  rpc, Keypair, TransactionBuilder, Networks, Operation, Address,
  nativeToScVal, scValToNative, xdr, Account, Transaction,
} from '@stellar/stellar-sdk';

const RPC_URL = 'https://soroban-testnet.stellar.org';
const server = new rpc.Server(RPC_URL, {
  headers: { 'User-Agent': 'curl/8.5.0' },
});
const OWNER = 'GC4ZPCU534EGCIZQ6OEITXEES6JTZKRNT6KJ3YEOZRQDDDK2V75LW75M';
const AGENT = 'GA422CL7356SNXVYEHVH45VS7VRKESK6FCSAP3ILTVXXJLOD5UOTAQUV';
const MERCHANT = 'GBC6KH5PYR45QNON5M7O4W2KWKXZHBOWI5SZZRC22INQUCJXSEQPWGUM';

import StellarHDWallet from 'stellar-hd-wallet';

function loadKeypair(name) {
  const toml = readFileSync(`${homedir()}/.config/stellar/identity/${name}.toml`, 'utf8');
  const secret = toml.match(/S[A-Z2-7]{55}/);
  if (secret) return Keypair.fromSecret(secret[0]);
  const phrase = toml.match(/seed_phrase\s*=\s*"([^"]+)"/);
  if (!phrase) throw new Error(`no secret or seed phrase in identity ${name}`);
  // Stellar CLI identities are SEP-5 mnemonics; account 0 = m/44'/148'/0'
  return Keypair.fromSecret(StellarHDWallet.fromMnemonic(phrase[1]).getSecret(0));
}
const ownerKp = loadKeypair('tasktill-owner');
const agentKp = loadKeypair('tasktill-agent');
if (ownerKp.publicKey() !== OWNER || agentKp.publicKey() !== AGENT) {
  throw new Error('identity public keys do not match expected addresses');
}

const seqCache = new Map();
async function loadAccount(pub) {
  // rpc getAccount returns not-found for this account on Protocol 30 RPC
  // with SDK 17.4; Horizon has it, so take the sequence from Horizon.
  if (!seqCache.has(pub)) {
    const res = await fetch(`https://horizon-testnet.stellar.org/accounts/${pub}`, {
      headers: { 'User-Agent': 'curl/8.5.0' },
    });
    if (!res.ok) throw new Error(`Horizon account ${pub}: HTTP ${res.status}`);
    const data = await res.json();
    seqCache.set(pub, BigInt(data.sequence));
  }
  return new Account(pub, seqCache.get(pub).toString());
}

async function submit(op, signer, label) {
  const account = await loadAccount(signer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  }).addOperation(op).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`${label} simulation failed: ${sim.error}`);
  }
  const builder = rpc.assembleTransaction(tx, sim);
  // Testnet rent for wasm upload exceeds the uint32 tx fee cap; per
  // CAP-0066 such txs go inside a fee-bump envelope (int64 outer fee).
  const quoted = BigInt(sim.minResourceFee ?? 0);
  let prepared;
  if (quoted > 4_000_000_000n) {
    console.log(`${label}: resourceFee ${quoted} exceeds uint32, wrapping in fee bump`);
    builder.setSorobanData(sim.transactionData.setResourceFee(100).build());
    const inner0 = builder.build();
    const envelope = inner0.toEnvelope();
    const innerTx = envelope.value.tx;
    innerTx.fee = 100;
    innerTx.ext.value.resourceFee = quoted;
    envelope.value.signatures = [];
    const inner = new Transaction(envelope, Networks.TESTNET);
    inner.sign(signer);
    prepared = TransactionBuilder.buildFeeBumpTransaction(
      signer,
      (quoted + 100_000n).toString(),
      inner,
      Networks.TESTNET,
    );
    prepared.sign(signer);
  } else {
    prepared = builder.build();
    prepared.sign(signer);
  }
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new Error(`${label} send failed: ${JSON.stringify(sent.errorResult)}`);
  }
  let result = await server.getTransaction(sent.hash);
  for (let i = 0; i < 30 && result.status === 'NOT_FOUND'; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    result = await server.getTransaction(sent.hash);
  }
  if (result.status !== 'SUCCESS') {
    throw new Error(`${label} tx ${sent.hash} status ${result.status}`);
  }
  seqCache.delete(signer.publicKey());
  console.log(`${label}: tx=${sent.hash}`);
  return { hash: sent.hash, returnValue: result.returnValue };
}

const addr = (a) => new Address(a).toScVal();
const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });
const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
const bytes32 = (buf) => xdr.ScVal.scvBytes(buf);

const health = await server.getHealth();
console.log(`RPC healthy, latestLedger=${health.latestLedger}`);

// 1. Upload wasm
const wasm = readFileSync(new URL('../../contracts/tasktill/target/wasm32v1-none/release/tasktill.wasm', import.meta.url));
const upload = await submit(Operation.uploadContractWasm({ wasm }), ownerKp, 'upload-wasm');
const wasmHash = Buffer.from(scValToNative(upload.returnValue));
console.log(`wasmHash=${wasmHash.toString('hex')}`);

// 2. Create contract instance
const create = await submit(
  Operation.createCustomContract({
    address: new Address(OWNER),
    wasmHash,
    salt: randomBytes(32),
  }),
  ownerKp,
  'create-contract',
);
const contractId = Address.fromScVal(create.returnValue).toString();
console.log(`CONTRACT_ID=${contractId}`);

const call = (fn, args, signer, label) =>
  submit(Operation.invokeContractFunction({ contract: contractId, function: fn, args }), signer, label);

// 3. init
await call('init', [addr(OWNER), addr(AGENT), i128(5000000), i128(20000000)], ownerKp, 'init');
// 4. set_allowlist
await call('set_allowlist', [xdr.ScVal.scvVec([addr(MERCHANT)])], ownerKp, 'set-allowlist');
// 5. create_envelope
const expiry = Math.floor(Date.now() / 1000) + 7 * 86400;
const purposeHash = createHash('sha256').update('tasktill-demo: pay for one API data call').digest();
const env = await call(
  'create_envelope',
  [addr(MERCHANT), i128(10000000), u64(expiry), bytes32(purposeHash)],
  ownerKp,
  'create-envelope',
);
const envelopeId = scValToNative(env.returnValue);
console.log(`ENVELOPE_ID=${envelopeId}`);
// 6. authorize_envelope_spend as agent
const auth = await call(
  'authorize_envelope_spend',
  [u64(envelopeId), addr(MERCHANT), i128(1000000)],
  agentKp,
  'authorize-envelope-spend',
);
const authorized = scValToNative(auth.returnValue);
console.log(`AUTHORIZED=${authorized}`);
if (authorized !== true) throw new Error('authorize_envelope_spend did not return true');
// 7. record_receipt bound to the authorize tx hash (x402 settlement pending)
const receipt = await call(
  'record_receipt',
  [addr(MERCHANT), i128(1000000), bytes32(Buffer.from(auth.hash, 'hex'))],
  agentKp,
  'record-receipt',
);
const receiptId = scValToNative(receipt.returnValue);
console.log(`RECEIPT_ID=${receiptId}`);

const out = {
  network: 'testnet',
  contractId,
  wasmHash: wasmHash.toString('hex'),
  owner: OWNER, agent: AGENT, merchant: MERCHANT,
  envelopeId: String(envelopeId),
  receiptId: String(receiptId),
  txHashes: {
    uploadWasm: upload.hash,
    createContract: create.hash,
    authorizeEnvelopeSpend: auth.hash,
    recordReceipt: receipt.hash,
  },
  explorer: `https://stellar.expert/explorer/testnet/contract/${contractId}`,
  deployedAt: new Date().toISOString(),
};
writeFileSync(new URL('../../deploy-testnet-result.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
