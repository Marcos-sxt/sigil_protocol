# Architecture — ZK Dual Eligibility on Stellar Soroban

## Overview

**ZK Dual Eligibility** verifies the logical conjunction:

```text
eligible(identity) = in_allowlist(identity) AND owns_eligible_nft(identity, collection, snapshotLedger)
```

in a **single BLS12-381 Groth16 proof** verified on Stellar Soroban, without revealing the participant's identity commitment, private secret, Merkle paths, or NFT `tokenId`.

## System Flow

```text
           Soroban NFT Contract (`nft_demo`)
             owner_of(token_id) @ snapshotLedger
                         │
                         ▼
Allowlist Registry ──► Snapshot Builder (scripts/setup-demo-state.mjs)
                         │
         ┌───────────────┴───────────────┐
         ▼                               ▼
  Allowlist Merkle Tree           NFT Snapshot Merkle Tree
  Poseidon255 (depth 4)           Poseidon255 (depth 4)
  root = allowlistRoot            root = nftRoot
         │                               │
         └───────────────┬───────────────┘
                         │  admin calls publish_snapshot()
                         ▼
         Soroban Policy Contract (`eligibility_gate`)
         Stores: allowlistRoot, nftRoot, collectionId,
                 snapshotLedger, enabled actionContexts,
                 used (actionContext, nullifier) map
                         ▲
                         │  verify_and_claim(snapshotId, actionContext, nullifier, proof)
                         │
     Off-chain Prover (`ctg zk prove main`)
     Circuit: `DualEligibility(4)` (Circom, -p bls12381)
     Private witness: identitySecret, allowlistSalt, tokenId, Merkle paths
     Public signals (6): [nullifier, allowlistRoot, nftRoot, collectionId, snapshotLedger, actionContext]
                         │
                         ▼
         Soroban Verifier Contract (`verifier`)
         Embedded BLS12-381 VK (`src/vk.rs` from `ctg zk build --embed-vk`)
         Native CAP-0059 pairing check -> true / false
```

## Components

### 1. Original Circom Circuit (`circuits/main.circom`, `circuits/merkle.circom`)
- Compiled with Circom 2.1.9 over `-p bls12381` via `ctg zk build main --embed-vk`.
- Uses **Poseidon255** parameterized for the BLS12-381 scalar field (`poseidon-bls12381-circom`).
- Domain separation tags:
  - `DOMAIN_IDENTITY = 1`: `identityCommitment = Poseidon255(2)(1, identitySecret)`
  - `DOMAIN_ALLOWLIST_LEAF = 2`: `allowlistLeaf = Poseidon255(3)(2, identityCommitment, allowlistSalt)`
  - `DOMAIN_NFT_LEAF = 3`: `nftLeaf = Poseidon255(5)(3, identityCommitment, collectionId, tokenId, snapshotLedger)`
  - `DOMAIN_MERKLE_NODE = 4`: `node = Poseidon255(3)(4, left, right)`
  - `DOMAIN_NULLIFIER = 5`: `nullifier = Poseidon255(3)(5, identitySecret, actionContext)`
- Public signal order (`public.json`, 6 signals):
  1. `nullifier` (output)
  2. `allowlistRoot` (public input)
  3. `nftRoot` (public input)
  4. `collectionId` (public input)
  5. `snapshotLedger` (public input)
  6. `actionContext` (public input)

### 2. Soroban Smart Contracts (Orchestrated by Caatinga)

All three contracts are declared in `caatinga.config.ts` with topological dependency resolution (`eligibility_gate` depends on `verifier` and `nft_demo`):

1. **`contracts/verifier` (`Groth16Verifier`)**
   - Caatinga BLS12-381 Groth16 verifier (`soroban-sdk 27.0.6`).
   - Exposes `verify_proof` (dynamic VK), `verify_proof_embedded` (VK compiled into `src/vk.rs` via `ctg zk build main --embed-vk`), and admin-gated in-place `upgrade`.
2. **`contracts/nft_demo` (`NftDemoContract`)**
   - SEP-50-aligned Soroban NFT collection (`name`, `symbol`, `balance`, `owner_of`, `mint`, `transfer`, `total_supply`, `token_ids`).
   - Provides real on-chain NFT ownership state read by `scripts/setup-demo-state.mjs` when constructing snapshots.
3. **`contracts/eligibility_gate` (`EligibilityGate`)**
   - Stores admin-authenticated snapshots (`allowlist_root`, `nft_root`, `collection_id`, `snapshot_ledger`, `active`), enabled `action_context` entries, and consumed `(action_context, nullifier)` pairs.
   - `verify_and_claim(snapshot_id, action_context, nullifier, proof)`:
     - Validates snapshot existence/active state and context authorization.
     - Rejects already-used nullifiers with `GateError::NullifierAlreadyUsed` (`#7`).
     - Reconstructs all 6 `Bls12381Fr` public signals **strictly from contract storage** (never trusting caller-supplied roots, collection IDs, or snapshot ledgers).
     - Calls `verifier.verify_proof_embedded(&proof, &pub_signals)` via Soroban cross-contract invocation.
     - Rejects invalid proofs with `GateError::InvalidProof` (`#8`) without mutating state.
     - Marks `(action_context, nullifier)` used and emits `EligibilityClaimed` (zero private data) only after verification passes.

## Why Embedded VK + Policy Gate?

A bare `verify_proof(vk, proof, pub_signals)` verifier lets a caller supply *any* `vk` and *any* `pub_signals`. Separating cryptographic verification (`verifier` with `--embed-vk`) from policy & replay enforcement (`eligibility_gate`) achieves both:
- Full compatibility with `ctg zk build --embed-vk`, `ctg upgrade verifier`, and `ctg zk invoke --embed-vk`.
- Production-grade on-chain authorization where neither the verification key nor the Merkle roots can be spoofed by callers.

