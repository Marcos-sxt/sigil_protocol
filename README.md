# ZK Dual Eligibility on Stellar Soroban (Caatinga)

> **Zero-Knowledge & Privacy — Caatinga Bounties Submission**  
> Prove `in_allowlist(identity) AND owns_eligible_nft(identity, collection, snapshot)` in a **single BLS12-381 Groth16 proof**, verified on Stellar testnet via Soroban contracts built, upgraded, and deployed with **Caatinga** (`@caatinga/cli@3.14.0`).

## What This Project Does

Participants prove **both** eligibility conditions simultaneously without revealing their identity secret, identity commitment, Merkle paths, or NFT `tokenId`:

```text
eligible(identity) = in_allowlist(identity) AND owns_eligible_nft(identity, collectionId, snapshotLedger)
```

- **Original Circom circuit (`DualEligibility(4)`):** 3,148 R1CS constraints over **BLS12-381** using domain-separated **Poseidon255** (`poseidon-bls12381-circom` + `poseidon-bls12381`), enforcing:
  - non-zero private `identitySecret` (`IsZero`),
  - single derived `identityCommitment` shared across **both** leaves (blocking cross-user credential mixing),
  - binary path selector constraints (`DualMux`) in both depth-4 Merkle trees,
  - binding of `(collectionId, tokenId, snapshotLedger)` inside the NFT ownership leaf,
  - deterministic context-scoped `nullifier` for replay protection.
- **No untrusted client parameters on-chain:**
  - The verification key is **compiled into `contracts/verifier/src/vk.rs`** via `ctg zk build main --embed-vk` and upgraded in-place via `ctg upgrade verifier`.
  - `contracts/eligibility_gate` stores admin-authenticated Merkle roots, `collection_id`, `snapshot_ledger`, and enabled `action_context` values, constructs all 6 `Bls12381Fr` public signals directly from contract storage, calls `verifier.verify_proof_embedded`, and consumes `(action_context, nullifier)` only after cryptographic verification succeeds.
- **Real on-chain NFT state:** `contracts/nft_demo` (SEP-50-aligned) is deployed on Stellar testnet; `scripts/setup-demo-state.mjs` mints demo tokens and reads real on-chain `owner_of(token_id)` state via Soroban RPC to construct Snapshot #1.

## Live Stellar Testnet Deployment

Tracked in [`caatinga.artifacts.json`](./caatinga.artifacts.json) (Protocol 30):

| Contract | Testnet Contract ID | Role |
|---|---|---|
| `verifier` | `CBB6KI6UEICQEQO46R2IFTB7KQOIUT2GDTCKTQ6CNQQTOI4373BS4VN7` | BLS12-381 Groth16 verifier with embedded VK (`verify_proof_embedded`) |
| `nft_demo` | `CD2GNEXT6L3SIII5NRCUBJE224IEOAC5P67CFPUUUINROX6K7IY4GUH7` | SEP-50-aligned Soroban NFT collection (`Caatinga Founders Pass`) |
| `eligibility_gate` | `CBAJN5YOGO77RJ3HWCKWOKPDOIKOLRH2LMMFHOZZZXVVDZKLSWOMDVTU` | Authenticated roots, context policy, nullifier replay guard (`dependsOn: ["verifier", "nft_demo"]`) |

- **Estimated verification cost (`ctg estimate verify main`, 6 public signals):** `61,860,000 / 400,000,000` CPU instructions (15.5%), `294 KB` memory (0.7%).

## Quick Start & Verification

```bash
npm install

# 1. Verify toolchain & testnet connectivity
CAATINGA_SOURCE=deployer npm run doctor

# 2. Build circuit (BLS12-381) + generate embedded VK
npm run zk:build

# 3. Build all 3 Soroban contracts via Caatinga
npm run build

# 4. Run local Rust unit tests (10/10) + circuit constraint tests (8/8)
npm test

# 5. Setup live testnet NFT state + Snapshot #1
CAATINGA_SOURCE=deployer npm run setup:demo

# 6. Run automated live Stellar testnet E2E tests (10/10: valid, tampered, forged root, wrong collection, replay)
CAATINGA_SOURCE=deployer npm run test:onchain

# 7. Run formatted walkthrough demo
CAATINGA_SOURCE=deployer npm run demo
```

See [`docs/deployment.md`](./docs/deployment.md) for full from-scratch deployment and upgrade instructions.

## Test Coverage Summary

| Suite | Command | Cases Verified |
|---|---|---|
| **Soroban Rust Unit Tests** | `npm run test:rust` | **10/10** — `verifier` (6: Groth16 pairing accept/reject, admin auth & upgrade guards), `nft_demo` (1: mint/owner/balance/transfer), `eligibility_gate` (3: claim + replay block, invalid proof leaves state untouched, missing/revoked snapshot & unauthorized context). |
| **Circuit Constraint Tests** | `npm run test:circuit` | **8/8** — `valid_eligible`, `not_allowlisted` (Carol), `no_eligible_nft` (Dave), `identity_mismatch` (Alice + Bob mix), `wrong_collection`, `wrong_snapshot_ledger`, `zero_secret`, `non_binary_path_index`. |
| **Live Testnet E2E Tests** | `npm run test:onchain` | **10/10** — `ctg zk invoke --embed-vk` accept, direct verifier rejects swapped G1 proof (`false`), flipped byte, altered public signal (`false`), `eligibility_gate` rejects tampered proof (`#8 InvalidProof`, nullifier untouched), unauthorized context (`#6`), forged Merkle roots (`#8`), wrong NFT collection (`#8`), accepts valid proof in live testnet tx & marks nullifier used, and rejects replay (`#7 NullifierAlreadyUsed`). |

## Documentation & Deliverables

- **Architecture:** [`docs/architecture.md`](./docs/architecture.md)
- **Threat Model (guarantees & explicit limitations):** [`docs/threat-model.md`](./docs/threat-model.md)
- **Reproducible Deployment Guide:** [`docs/deployment.md`](./docs/deployment.md)
- **Caatinga Friction Log:** [`docs/caatinga-friction-log.md`](./docs/caatinga-friction-log.md)
- **Demo Video Script (≤3 min):** [`docs/demo-script.md`](./docs/demo-script.md)

## Repository Layout

```text
zk-dual-eligibility/
├── caatinga.config.ts              # 3-contract dependency graph + BLS12-381 ZK config
├── caatinga.artifacts.json         # Live testnet contract IDs, WASM hashes, upgrade history
├── circuits/
│   ├── main.circom                 # Original DualEligibility(4) circuit (3,148 constraints)
│   └── merkle.circom               # IsZero, DualMux, domain-separated Poseidon255 MerkleTreeRoot
├── contracts/
│   ├── verifier/                   # Caatinga Groth16 BLS12-381 verifier + generated embedded vk.rs
│   ├── nft_demo/                   # SEP-50-aligned Soroban NFT collection
│   └── eligibility_gate/           # Policy, authenticated snapshots, nullifier replay guard
├── scripts/
│   ├── lib/crypto.mjs              # Poseidon255 BLS12-381 Merkle trees & witness builders
│   ├── lib/stellar.mjs             # Soroban CLI + @caatinga/zk proof serialization helpers
│   ├── setup-demo-state.mjs        # Mints demo NFTs, reads live on-chain ownership, publishes Snapshot #1
│   ├── generate-proof.mjs          # Generates proof via `ctg zk prove main`
│   ├── test-circuit.mjs            # 8 automated circuit constraint tests
│   ├── test-onchain.mjs            # 10 automated live Stellar testnet E2E tests
│   └── demo.mjs                    # Formatted end-to-end demo script
└── docs/
    ├── architecture.md
    ├── threat-model.md
    ├── deployment.md
    ├── caatinga-friction-log.md
    └── demo-script.md
```
