<p align="center">
  <img src="./docs/sigil-logo.png" alt="Sigil Logo" width="168" />
</p>

# Sigil — ZK Dual Eligibility on Stellar Soroban (Caatinga)

> **Zero-Knowledge & Privacy — Caatinga Bounties Submission**  
> **Sigil** proves `in_allowlist(identity) AND owns_eligible_nft(identity, collectionId, snapshotLedger)` in a **single BLS12-381 Groth16 proof**, verified on Stellar testnet via Soroban smart contracts built, upgraded, and orchestrated with **Caatinga** (`@caatinga/cli@3.14.0`).  
> Includes **Masquerade** (`apps/web`) strictly as an end-to-end reference use case demonstrating client-side proof generation and on-chain verification without changing any protocol guarantees.

This README is written as a **self-contained technical reference** so engineers, auditors, and AI coding agents can understand the entire protocol, cryptographic invariants, contract interfaces, state layout, generated artifacts, commands, and Caatinga quirks from this file alone.

---

## Table of Contents

1. [Core Problem & Security Invariants](#1-core-problem--security-invariants)
2. [System Architecture & Data Flow](#2-system-architecture--data-flow)
3. [Cryptographic & Circuit Specification](#3-cryptographic--circuit-specification)
4. [Soroban Smart Contracts Reference](#4-soroban-smart-contracts-reference)
5. [Live Stellar Testnet Deployment & Artifacts](#5-live-stellar-testnet-deployment--artifacts)
6. [Scripts, Demo Identities & Generated Artifacts](#6-scripts-demo-identities--generated-artifacts)
7. [Prerequisites & Commands](#7-prerequisites--commands)
8. [Test Coverage & Verification Matrix](#8-test-coverage--verification-matrix)
9. [Threat Model Summary & Explicit Non-Guarantees](#9-threat-model-summary--explicit-non-guarantees)
10. [AI / Developer Guardrails & Caatinga Quirks](#10-ai--developer-guardrails--caatinga-quirks)
11. [Repository Layout & Documentation Index](#11-repository-layout--documentation-index)

---

## 1. Core Problem & Security Invariants

Participants prove **both** eligibility predicates simultaneously in one proof without revealing their `identitySecret`, `identityCommitment`, `allowlistSalt`, Merkle membership paths, or NFT `tokenId`:

```text
eligible(identity) = in_allowlist(identity) AND owns_eligible_nft(identity, collectionId, snapshotLedger)
```

### Non-Negotiable Protocol Invariants

1. **Single-Identity Binding:** Both the allowlist Merkle leaf and the NFT ownership Merkle leaf hash the **exact same** `identityCommitment = Poseidon255(1, identitySecret)`. Mixing Alice's allowlist credential with Bob's NFT leaf is impossible in R1CS.
2. **Zero Untrusted Client Policy Inputs:** `contracts/eligibility_gate` **never** accepts Merkle roots, `collectionId`, `snapshotLedger`, or a verification key from callers. It loads admin-published `SnapshotRecord` values from contract storage, constructs all 6 `Bls12381Fr` public signals itself, and calls `verifier.verify_proof_embedded`.
3. **Embedded Verification Key:** The Groth16 verification key is compiled directly into [`contracts/verifier/src/vk.rs`](./contracts/verifier/src/vk.rs) via `ctg zk build main --embed-vk` and updated in-place via `ctg upgrade verifier`.
4. **Atomic Post-Verification State Mutation:** `(action_context, nullifier)` is recorded as used and `EligibilityClaimed` is emitted **only after** snapshot checks, context authorization, replay checks, and Groth16 pairing verification all succeed.
5. **Distinct Failure Modes:** Cryptographic proof failure (`GateError::InvalidProof = #8`) and valid-proof replay (`GateError::NullifierAlreadyUsed = #7`) return distinct contract errors.

---

## 2. System Architecture & Data Flow

```text
           Soroban NFT Contract (`nft_demo`)
             owner_of(token_id) @ snapshotLedger
                         │
                         ▼
Allowlist Registry ──► Snapshot Builder (`scripts/setup-demo-state.mjs`)
                         │
         ┌───────────────┴───────────────┐
         ▼                               ▼
  Allowlist Merkle Tree           NFT Snapshot Merkle Tree
  Poseidon255 (depth 4)           Poseidon255 (depth 4)
  root = allowlistRoot            root = nftRoot
         │                               │
         └───────────────┬───────────────┘
                         │  admin calls `publish_snapshot()` + `set_context_enabled()`
                         ▼
         Soroban Policy Contract (`eligibility_gate`)
         Storage: SnapshotRecord(snapshot_id), ContextEnabled(action_context),
                  UsedNullifier(action_context, nullifier), ClaimCount(action_context)
                         ▲
                         │  `verify_and_claim(snapshot_id, action_context, nullifier, proof)`
                         │
     Off-chain Prover (`ctg zk prove main` -> snarkjs Groth16)
     Circuit: `DualEligibility(4)` (`circuits/main.circom`, `-p bls12381`)
     Private witness (19 signals): identitySecret, allowlistSalt, tokenId, 2x Merkle paths
     Public signals (6 signals): [nullifier, allowlistRoot, nftRoot, collectionId, snapshotLedger, actionContext]
                         │
                         ▼  cross-contract call: `verify_proof_embedded(proof, pub_signals)`
         Soroban Verifier Contract (`verifier`)
         Embedded BLS12-381 VK (`src/vk.rs`) + CAP-0059 native `bls12_381.pairing_check` -> bool
```

---

## 3. Cryptographic & Circuit Specification

### Primitives & Field

- **Proof System:** Groth16 over **BLS12-381** (`-p bls12381`), verified on-chain with Soroban native CAP-0059 pairing host functions (`soroban-sdk 27.0.6`).
- **Scalar Field (`Fr`):** `r = 52435875175126190479447740508185965837690552500527637822603658699938581184513`
- **Hash Function:** **Poseidon255** parameterized specifically for BLS12-381 (`poseidon-bls12381-circom` in Circom, `poseidon-bls12381` in JS). Standard `circomlib` Poseidon constants target BN254 and **must not** be used.
- **Deterministic String-to-Field Mapping (`stringToField` in [`scripts/lib/crypto.mjs`](./scripts/lib/crypto.mjs)):** `BigInt("0x" + sha256(utf8(label))) mod r`.
- **Merkle Trees:** Depth `TREE_DEPTH = 4` (capacity `16` leaves; unused slots padded with `0n`).

### Domain-Separated Hash Formulas

Must match bit-for-bit between [`circuits/main.circom`](./circuits/main.circom), [`circuits/merkle.circom`](./circuits/merkle.circom), and [`scripts/lib/crypto.mjs`](./scripts/lib/crypto.mjs):

| Purpose | Tag | Formula |
|---|---|---|
| Identity Commitment | `DOMAIN_IDENTITY = 1` | `identityCommitment = Poseidon255(2)(1, identitySecret)` |
| Allowlist Leaf | `DOMAIN_ALLOWLIST_LEAF = 2` | `allowlistLeaf = Poseidon255(3)(2, identityCommitment, allowlistSalt)` |
| NFT Ownership Leaf | `DOMAIN_NFT_LEAF = 3` | `nftLeaf = Poseidon255(5)(3, identityCommitment, collectionId, tokenId, snapshotLedger)` |
| Merkle Internal Node | `DOMAIN_MERKLE_NODE = 4` | `node = Poseidon255(3)(4, left, right)` |
| Action Nullifier | `DOMAIN_NULLIFIER = 5` | `nullifier = Poseidon255(3)(5, identitySecret, actionContext)` |

### Circuit Signals & Constraints (`DualEligibility(4)`, 3,148 R1CS Constraints)

**Public Signals (exact order in `.artifacts/zk/main/public.json` and `pub_signals: Vec<Fr>`):**

| Index | Signal Name | Kind | Source in `EligibilityGate` |
|---|---|---|---|
| `0` | `nullifier` | Circom `output` | Caller-supplied `nullifier` (verified to equal `Poseidon255(5, identitySecret, actionContext)`) |
| `1` | `allowlistRoot` | Public `input` | `snapshot.allowlist_root` from storage |
| `2` | `nftRoot` | Public `input` | `snapshot.nft_root` from storage |
| `3` | `collectionId` | Public `input` | `snapshot.collection_id` from storage |
| `4` | `snapshotLedger` | Public `input` | `snapshot.snapshot_ledger` from storage |
| `5` | `actionContext` | Public `input` | Enabled `action_context` argument |

**Private Witness Signals (19 inputs, never transmitted on-chain):**
- `identitySecret` (non-zero enforced via `IsZero().out === 0`)
- `allowlistSalt`
- `tokenId`
- `allowlistPathElements[4]`, `allowlistPathIndices[4]` (binary selector enforced via `DualMux`: `s * (1 - s) === 0`)
- `nftPathElements[4]`, `nftPathIndices[4]` (binary selector enforced via `DualMux`: `s * (1 - s) === 0`)

**Proof Serialization (`snarkjs` -> Soroban):**
`snarkjsProofToSorobanArg()` in [`scripts/lib/stellar.mjs`](./scripts/lib/stellar.mjs) calls `serializeProof(proofJson)` from `@caatinga/zk` and `concatG1Bytes` / `concatG2Bytes` from `@caatinga/zk/browser` to emit uncompressed BLS12-381 hex `{ a, b, c }` matching Soroban's `Proof` struct.

---

## 4. Soroban Smart Contracts Reference

Declared in [`caatinga.config.ts`](./caatinga.config.ts) with dependency graph `eligibility_gate -> [verifier, nft_demo]`:

### 4.1 `verifier` — `Groth16Verifier` ([`contracts/verifier/src/lib.rs`](./contracts/verifier/src/lib.rs))

- **Constructor:** `__constructor(admin: Address)`
- **Methods:**
  - `admin() -> Result<Address, Groth16Error>`
  - `upgrade(new_wasm_hash: BytesN<32>) -> Result<(), Groth16Error>` (requires `admin` auth)
  - `verify_proof(vk: VerificationKey, proof: Proof, pub_signals: Vec<Fr>) -> Result<bool, Groth16Error>` (dynamic VK)
  - `verify_proof_embedded(proof: Proof, pub_signals: Vec<Fr>) -> Result<bool, Groth16Error>` (uses embedded `vk::embedded_vk`)
- **Types:**
  - `Proof { a: G1Affine, b: G2Affine, c: G1Affine }`
  - `VerificationKey { alpha: G1Affine, beta: G2Affine, gamma: G2Affine, delta: G2Affine, ic: Vec<G1Affine> }`
- **Errors (`Groth16Error`):** `#0 MalformedVerifyingKey` (`pub_signals.len() + 1 != vk.ic.len()`), `#1 AdminNotSet`

### 4.2 `nft_demo` — `NftDemoContract` ([`contracts/nft_demo/src/lib.rs`](./contracts/nft_demo/src/lib.rs))

SEP-50-aligned Soroban NFT collection (`"Caatinga Founders Pass"`, `"CFP"`) with deterministic indexing for snapshot builders:

- **Constructor:** `__constructor(admin: Address, name: String, symbol: String)`
- **Methods:**
  - Read: `admin()`, `name()`, `symbol()`, `total_supply() -> u32`, `token_ids() -> Vec<u32>`, `balance(owner: Address) -> u32`, `owner_of(token_id: u32) -> Result<Address, NftError>`
  - Write: `mint(to: Address, token_id: u32)` (requires `admin` auth), `transfer(from: Address, to: Address, token_id: u32)` (requires `from` auth)
- **Errors (`NftError`):** `#1 AdminNotSet`, `#2 TokenAlreadyMinted`, `#3 TokenNotFound`, `#4 NotTokenOwner`

### 4.3 `eligibility_gate` — `EligibilityGate` ([`contracts/eligibility_gate/src/lib.rs`](./contracts/eligibility_gate/src/lib.rs))

Policy wrapper authenticating roots, collection IDs, snapshot ledgers, contexts, and nullifier consumption:

- **Constructor:** `__constructor(admin: Address, verifier: Address, nft_contract: Address)`
- **Admin Methods (all require `admin` auth):**
  - `upgrade(new_wasm_hash: BytesN<32>)`
  - `publish_snapshot(snapshot_id: u32, allowlist_root: U256, nft_root: U256, collection_id: U256, snapshot_ledger: u64) -> Result<SnapshotRecord, GateError>`
  - `revoke_snapshot(snapshot_id: u32) -> Result<SnapshotRecord, GateError>`
  - `set_context_enabled(action_context: U256, enabled: bool)`
- **Read Methods:**
  - `admin()`, `verifier()`, `nft_contract()`, `latest_snapshot_id()`, `get_snapshot(snapshot_id)`, `is_context_enabled(action_context)`, `is_nullifier_used(action_context, nullifier)`, `claim_count(action_context)`
  - `verify_eligibility(snapshot_id: u32, action_context: U256, nullifier: U256, proof: Proof) -> Result<bool, GateError>` (read-only simulation; does not consume nullifier)
- **Claim Method:**
  - `verify_and_claim(snapshot_id: u32, action_context: U256, nullifier: U256, proof: Proof) -> Result<bool, GateError>`
  - On success: sets `UsedNullifier(action_context, nullifier) = true`, increments `ClaimCount(action_context)`, and emits event `EligibilityClaimed { #[topic] snapshot_id, #[topic] action_context, nullifier }` (zero private fields).
- **Errors (`GateError`):**

| Code | Variant | Meaning |
|---|---|---|
| `#1` | `AdminNotSet` | Missing admin in instance storage |
| `#2` | `VerifierNotSet` | Missing verifier address in instance storage |
| `#3` | `SnapshotNotFound` | `snapshot_id` was never published |
| `#4` | `SnapshotRevoked` | `snapshot.active == false` |
| `#5` | `SnapshotAlreadyExists` | `snapshot_id` already published |
| `#6` | `UnauthorizedContext` | `action_context` not enabled |
| `#7` | `NullifierAlreadyUsed` | Replay attempt for `(action_context, nullifier)` |
| `#8` | `InvalidProof` | Verifier returned `false` or trapped |

---

## 5. Live Stellar Testnet Deployment & Artifacts

Tracked in [`caatinga.artifacts.json`](./caatinga.artifacts.json) (Stellar Testnet, Protocol 30):

| Contract | Testnet Contract ID | WASM SHA-256 | Dependencies |
|---|---|---|---|
| `verifier` | `CBB6KI6UEICQEQO46R2IFTB7KQOIUT2GDTCKTQ6CNQQTOI4373BS4VN7` | `7293da97ebc75321b81f8c0ae23eae45348e427dd7035b15984e0ecb3b566554` | `—` |
| `nft_demo` | `CD2GNEXT6L3SIII5NRCUBJE224IEOAC5P67CFPUUUINROX6K7IY4GUH7` | `0e83e7cc773f98a5ff22e7a2710cd7cbd29d26fa7b3446a9e2777e87876da48d` | `—` |
| `eligibility_gate` | `CBAJN5YOGO77RJ3HWCKWOKPDOIKOLRH2LMMFHOZZZXVVDZKLSWOMDVTU` | `3211cc0bc53e715042fdcd1d0ada1ef5ebfa49ae518cac7357828477db3642b0` | `verifier`, `nft_demo` |

- **Upgrade provenance:** `verifier` was initially deployed with a minimal spike WASM (`ade7875e...`) and upgraded in-place via `ctg upgrade verifier` to `7293da97...` (preserving `CBB6KI6U...4VN7`).
- **Estimated verification cost (`npx ctg estimate verify main`, 6 public signals):** `61,860,000 / 400,000,000` CPU instructions (`15.5%`), `294 KB` memory (`0.7%`).
- **Snapshot #1 on `eligibility_gate`:**
  - `snapshotLedger`: `5885775`
  - `collectionId`: `33061429027931824509899548008811482692016684227444249605625885398019797443463` (`stringToField(nft_demo contractId)`)
  - `actionContext`: `11456435214569853801526826893625148251992032963456839365364000147945623895842` (`stringToField("caatinga:dual-eligibility:claim:v1")`)
  - `allowlistRoot`: `43166058818859761217153756974359879512183602695529200842597187909771921302245`
  - `nftRoot`: `24180089438005289399381615806891623684894588066348649326079363105093487838153`

---

## 6. Scripts, Demo Identities & Generated Artifacts

### Demo Participant Matrix (`scripts/setup-demo-state.mjs`)

| Participant | Stellar Identity | In Allowlist? | Minted NFT | Dual-Eligible? |
|---|---|---|---|---|
| `alice` | `${CAATINGA_SOURCE}` (`deployer`) | Yes | `#101` | **Yes** |
| `bob` | `zk_demo_bob` | Yes | `#102` | **Yes** |
| `carol` | `zk_demo_carol` | **No** | `#103` | No (negative test) |
| `dave` | `zk_demo_dave` | Yes | **None** | No (negative test) |

### Gitignored Local Artifacts (Reproducibly Regenerated)

Note: `.artifacts/` and `circuits/input.json` are gitignored in [`.gitignore`](./.gitignore).

| File | Producer | Consumer(s) | Contents |
|---|---|---|---|
| `.artifacts/zk/main/*` | `ctg zk build main --embed-vk` | `ctg zk prove`, `test-circuit.mjs`, `test-onchain.mjs`, `demo.mjs` | `main.wasm`, `main.r1cs`, `circuit_final.zkey`, `verification_key.json`, `ceremony.json`, `proof.json`, `public.json` |
| `circuits/input.json` | `generate-proof.mjs`, `test-onchain.mjs`, `demo.mjs` | `ctg zk prove main` | Current circuit input JSON |
| `.artifacts/demo/snapshot.json` | `setup-demo-state.mjs` | `generate-proof.mjs`, `test-onchain.mjs`, `demo.mjs` | Public snapshot metadata, roots, Merkle proofs (`allowlistProofs`, `nftProofs`) |
| `.artifacts/demo/demo-secrets.json` | `setup-demo-state.mjs` | `generate-proof.mjs`, `test-onchain.mjs`, `demo.mjs` | Demo-only `identitySecret`, `allowlistSalt`, `expectedNullifier` |

### Scripts Inventory

- [`scripts/setup-demo-state.mjs`](./scripts/setup-demo-state.mjs): Mints NFTs `#101..#103` (idempotent), queries `token_ids()` + `owner_of()` at `getLatestLedger()`, builds Poseidon255 Merkle trees, calls `publish_snapshot()` and `set_context_enabled()`, writes `.artifacts/demo/{snapshot,demo-secrets}.json`.
- [`scripts/generate-proof.mjs`](./scripts/generate-proof.mjs): Builds `circuits/input.json` for a participant (`alice` or `bob`) and runs `npx ctg zk prove main`.
- [`scripts/test-circuit.mjs`](./scripts/test-circuit.mjs): Runs 8 local Circom/snarkjs constraint tests (invokes `~/.caatinga/zk-tools/snarkjs-0.7.5/.../snarkjs` directly in temp dirs).
- [`scripts/test-onchain.mjs`](./scripts/test-onchain.mjs): Runs 10 live Stellar testnet tests (auto-enables a fresh timestamped `actionContext` in Test 9 if Alice's default nullifier was already consumed, so re-runs remain idempotent).
- [`scripts/demo.mjs`](./scripts/demo.mjs): End-to-end walkthrough for Bob (fresh context -> `ctg zk prove` -> `ctg zk invoke --embed-vk` -> tampered proof rejected -> valid proof accepted on-chain -> replay rejected).

---

## 7. Prerequisites & Commands

### Toolchain Versions Tested

- **Node.js:** 22+ (tested on `v24.16.0`) & `npm` (`11.16.0`)
- **Rust:** `1.91.1+` (tested on `1.96.1`) with `wasm32v1-none` target (`rustup target add wasm32v1-none`)
- **Stellar CLI:** `23.0.0+` (tested on `27.0.0`) with a funded testnet key (default alias `deployer`, override via `CAATINGA_SOURCE`)
- **Soroban SDK:** `27.0.6` (`ark-bls12-381`, `ark-serialize`, `ark-ff` in `verifier` dev-dependencies)
- **Caatinga:** `@caatinga/cli@3.14.0`, `@caatinga/core@3.14.0`, `@caatinga/zk@3.14.0`
- **ZK Tools (auto-cached in `~/.caatinga/zk-tools` by `ctg zk build`):** `circom v2.1.9`, `snarkjs v0.7.5`

### Environment Variables

- `CAATINGA_SOURCE`: Stellar CLI key alias for signing/deploying/invoking (default: `deployer`).
- `CAATINGA_NETWORK`: Target network in `caatinga.config.ts` (default: `testnet`).
- `SOROBAN_RPC_URL`: Override RPC endpoint (default: `https://soroban-testnet.stellar.org`).

### Quick Start & Verification

```bash
npm install

# 1. Verify toolchain & Stellar testnet connectivity
CAATINGA_SOURCE=deployer npm run doctor

# 2. Compile DualEligibility(4) over BLS12-381 & generate embedded VK (`contracts/verifier/src/vk.rs`)
npm run zk:build

# 3. Build all 3 Soroban contracts via Caatinga
npm run build

# 4. Run local Rust unit tests (10/10) + circuit constraint tests (8/8)
npm test

# 5. (Optional) Deploy fresh contract instances to testnet (omit --force to reuse caatinga.artifacts.json)
npx ctg deploy --network testnet --source deployer --force

# 6. Mint demo NFTs (if needed), read live on-chain ownership, and publish Snapshot #1
CAATINGA_SOURCE=deployer npm run setup:demo

# 7. Run all 10 live Stellar testnet acceptance, rejection, and replay tests
CAATINGA_SOURCE=deployer npm run test:onchain

# 8. Run formatted 5-step walkthrough demo
CAATINGA_SOURCE=deployer npm run demo

# 9. Run the Masquerade backendless web app (`apps/web`)
cd apps/web && npm install && npm run dev
```

### Reference Use Case Frontend (`apps/web`, 100% Backendless)

**Masquerade** is a static-exportable Next.js 15 reference application demonstrating one concrete use case (private venue/event admission) built on top of **Sigil** with zero backend API routes:

- **Client-side Groth16 prover:** Web Worker (`src/workers/prover.worker.ts`) running `snarkjs@0.7.5` over `/zk/main.wasm` + `/zk/circuit_final.zkey` and serializing BLS12-381 points via `@caatinga/zk/browser`.
- **Direct Stellar Testnet integration (`src/lib/stellar/soroban.ts`):** reads live snapshot, context policies, nullifier state, and `EligibilityClaimed` events from Soroban RPC (`@stellar/stellar-sdk@17.4.0`), submitting `verify_and_claim` via an auto-provisioned disposable Friendbot testnet keypair or **Freighter**, alongside read-only RPC simulation.
- **Confirmed-only admission UX & audit views:** reveals the entrance pass + scannable QR handoff only after a confirmed on-chain `verify_and_claim` transaction consumes the nullifier; isolates **Demonstration controls** (all 5 synthetic personas, 5 contexts, and G1 proof tampering `#8`), **Proof details** (6 public signals in exact order), **Gatekeeper** (zero-knowledge verdict without witness leaks), and **Organizer** (read-only contract state).
- **Artifact sync:** `scripts/sync-web-artifacts.mjs` (runs automatically on `predev` / `prebuild`) copies `caatinga.artifacts.json`, `.artifacts/zk/main/*`, and `.artifacts/demo/snapshot.json` into `apps/web/`.
- **Testnet demo contexts enabled on `eligibility_gate`:** `masquerade:grand-ball:v3`, `masquerade:velvet-salon:v3`, `masquerade:midnight-gallery:v3`, and `caatinga:dual-eligibility:claim:v1` (plus disabled `masquerade:vault-restricted:v1` to demonstrate Error `#6 UnauthorizedContext`).

See [`docs/deployment.md`](./docs/deployment.md) for in-place VK upgrades (`ctg upgrade verifier`) and mainnet MPC ceremony requirements (`ctg zk import-ceremony`, `ctg zk verify-ceremony`).

---

## 8. Test Coverage & Verification Matrix

| Suite | Command | Scope & Cases |
|---|---|---|
| **Rust Unit Tests** | `npm run test:rust` | **10/10** — `verifier` (6: constructor admin, admin auth/non-admin/unsigned upgrade, missing admin errors, real BLS12-381 Groth16 pairing accept/reject); `nft_demo` (1: mint/owner/balance/transfer/errors); `eligibility_gate` (3, using test-only `MockVerifier` to isolate policy/state logic: valid claim + replay `#7`, invalid proof `#8` leaves nullifier untouched, missing `#3` / revoked `#4` snapshot & unauthorized context `#6`). |
| **Circuit Constraint Tests** | `npm run test:circuit` | **8/8** — `valid_eligible` (Alice), `not_allowlisted` (Carol), `no_eligible_nft` (Dave), `identity_mismatch` (Alice allowlist + Bob NFT), `wrong_collection`, `wrong_snapshot_ledger`, `zero_secret` (`IsZero`), `non_binary_path_index` (`DualMux`). |
| **Live Testnet E2E** | `npm run test:onchain` | **10/10** — `[1]` `ctg zk invoke --embed-vk` accept; `[2]` direct `verifier` rejects swapped `a`/`c` G1 points (`false`); `[3]` rejects flipped proof byte; `[4]` rejects altered public signal (`false`); `[5]` `eligibility_gate` rejects tampered proof (`#8 InvalidProof`, nullifier untouched); `[6]` rejects unauthorized context (`#6`); `[7]` rejects proof built for forged Merkle roots (`#8`); `[8]` rejects proof for wrong collection (`#8`); `[9]` accepts valid proof in live testnet tx (`true`, marks nullifier used); `[10]` rejects immediate replay (`#7 NullifierAlreadyUsed`). |

---

## 9. Threat Model Summary & Explicit Non-Guarantees

Full analysis in [`docs/threat-model.md`](./docs/threat-model.md). Key explicit limitations:

1. **Snapshot Staleness:** A proof attests to NFT ownership at `snapshotLedger`, not real-time ownership at submission time. Post-snapshot transfers remain eligible until admin calls `revoke_snapshot(snapshot_id)` and publishes a new snapshot.
2. **Trusted Snapshot Builder (MVP):** The admin/builder is trusted to accurately map Stellar wallets to registered `identityCommitment`s and publish authentic roots (though it never learns `identitySecret`).
3. **Off-Chain Wallet Binding:** `DualEligibility` proves knowledge of `identitySecret` matching the registered `identityCommitment`; binding that commitment to an Ed25519 Stellar keypair happens off-chain during registration.
4. **Transaction-Sender Linkability:** `EligibilityGate` never takes or logs a wallet address or `tokenId`, but Stellar's transaction `--source` account is public on-ledger. Unlinkable submission requires a relayer / fee-bump sponsor or separate funded account.
5. **Dev Trusted Setup (Testnet Only):** `ctg zk build` uses a `dev-single-party` ceremony (`.artifacts/zk/main/ceremony.json`). Mainnet requires an audited MPC ceremony imported via `ctg zk import-ceremony`.
6. **Small Anonymity Set:** Demo depth `4` (3–4 active leaves) is for demonstration; production deployments should increase `DualEligibility(levels)` (Groth16 verification cost depends only on the 6 public signals, not Merkle depth).

---

## 10. AI / Developer Guardrails & Caatinga Quirks

If you (human or AI) are modifying or extending this repository, observe these verified constraints (details in [`docs/caatinga-friction-log.md`](./docs/caatinga-friction-log.md)):

- **Keep circuit includes relative to `circuits/`:** `@caatinga/zk@3.14.0` invokes `circom` without `-l node_modules`, so [`circuits/merkle.circom`](./circuits/merkle.circom) uses `include "../node_modules/poseidon-bls12381-circom/circuits/poseidon255.circom";`.
- **Keep all `.circom` files flat inside `circuits/`:** `hashCircuitSources()` in `@caatinga/zk@3.14.0` scans `circuits/` non-recursively. Files placed in `circuits/lib/` are ignored by `ctg status` drift detection.
- **Keep circuit & contract in lockstep:** Any edit to `circuits/*.circom` changes the verification key and requires:
  `npm run zk:build && npx ctg build verifier && npx ctg upgrade verifier --network testnet --source deployer`.
  Also preserve the exact 6-element ordering in `circuits/main.circom` and `EligibilityGate::check_proof_on_verifier`.
- **`ctg estimate` command placement:** Cost estimation is `npx ctg estimate verify main` (top-level `ctg estimate`, **not** `ctg zk estimate`).
- **`--embed-vk` CLI help vs reality:** In `@caatinga/cli@3.14.0`, `ctg zk invoke --help` still prints an outdated "experimental — not supported end-to-end yet" string, even though `--embed-vk` works end-to-end on testnet.

---

## 11. Repository Layout & Documentation Index

```text
zk-dual-eligibility/
├── caatinga.config.ts              # 3-contract dependency graph + BLS12-381 ZK config
├── caatinga.artifacts.json         # Live testnet contract IDs, WASM hashes, upgrade history
├── package.json                    # Scripts for build, zk:build, setup:demo, tests, demo
├── circuits/
│   ├── main.circom                 # Original DualEligibility(4) circuit (3,148 constraints)
│   └── merkle.circom               # IsZero, DualMux, domain-separated Poseidon255 MerkleTreeRoot
├── contracts/
│   ├── verifier/                   # Groth16Verifier (BLS12-381) + generated src/vk.rs
│   ├── nft_demo/                   # SEP-50-aligned Soroban NFT collection
│   └── eligibility_gate/           # Policy, authenticated snapshots, nullifier replay guard
├── scripts/
│   ├── lib/crypto.mjs              # Poseidon255 BLS12-381 Merkle trees, field & witness helpers
│   ├── lib/stellar.mjs             # Stellar CLI wrapper + @caatinga/zk proof serialization
│   ├── setup-demo-state.mjs        # Mints NFTs, reads live RPC state, publishes Snapshot #1
│   ├── generate-proof.mjs          # Builds circuits/input.json & runs `ctg zk prove main`
│   ├── test-circuit.mjs            # 8 automated Circom/snarkjs constraint tests
│   ├── test-onchain.mjs            # 10 automated live Stellar testnet E2E tests
│   └── demo.mjs                    # Formatted 5-step live testnet walkthrough
├── docs/
│   ├── architecture.md             # System flow & design rationale
│   ├── threat-model.md             # Assets, adversaries, mitigations & non-guarantees
│   ├── deployment.md               # From-scratch reproduction, upgrade & MPC ceremony guide
│   ├── caatinga-friction-log.md    # Verified CLI/SDK friction log & workarounds
│   └── demo-script.md              # ≤3 minute demo video script
└── apps/web/                       # Masquerade use-case Next.js frontend (Guest, Gatekeeper, Organizer)
    ├── public/zk/                  # Synced main.wasm, circuit_final.zkey, verification_key.json
    ├── public/demo/snapshot.json   # Synced public Snapshot #1 manifest
    ├── public/images/              # Editorial visual plates
    └── src/
        ├── app/                    # Static-export Next.js App Router + OKLCH theme tokens
        ├── components/             # GuestPortal, AdmissionDesk, OrganizerPanel, AdmissionDoorsCeremony, opening/
        ├── workers/                # Client-side snarkjs Groth16 Web Worker
        └── lib/                    # Browser Poseidon255 witness builder, Passkey helper & Soroban RPC client
```
