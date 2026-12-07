# Threat Model — ZK Dual Eligibility on Stellar Soroban

> **Scope:** Evaluates the cryptographic guarantees, trust boundaries, adversary classes, and explicit non-guarantees of the **ZK Dual Eligibility** (`Allowlist AND Eligible NFT`) protocol deployed on Stellar testnet via Caatinga.

## 1. Assets and Security Objectives

| Asset / Objective | Protection Mechanism |
|---|---|
| **Participant identity secret (`identitySecret`)** | Private Circom witness; never sent on-chain, never logged by contracts, never shared with the snapshot builder. |
| **Participant identity commitment & wallet linkability** | `identityCommitment` and `allowlistSalt` remain private inputs to the circuit; only Merkle roots and action-scoped `nullifier` appear on-chain. |
| **Specific NFT token ID (`tokenId`)** | Private circuit witness; proves ownership of *some* eligible token in the snapshot without disclosing *which* token ID. |
| **Dual-condition conjunction (`Allowlist AND NFT`)** | Single Groth16 proof binds both Merkle leaves to the same `identityCommitment = Poseidon255(1, identitySecret)`. |
| **Policy integrity (roots, collection, snapshot, context, VK)** | Authenticated on-chain in `EligibilityGate` storage (`SnapshotRecord`, `ContextEnabled`) and compiled into `Groth16Verifier` (`vk.rs` via `--embed-vk`). Clients cannot supply arbitrary roots or VKs to `EligibilityGate`. |
| **Single-use / replay prevention** | Deterministic context-scoped nullifier `Poseidon255(5, identitySecret, actionContext)` stored in `UsedNullifier(action_context, nullifier)` only *after* proof and policy verification succeed. |

## 2. Cryptographic & Protocol Primitives

- **Proof system:** Groth16 over **BLS12-381** (Soroban CAP-0059 native host functions, verified on-chain via `soroban-sdk 27.0.6`).
- **Hash function:** **Poseidon255** parameterized explicitly for the BLS12-381 scalar field (`r = 52435875175126190479447740508185965837690552500527637822603658699938581184513`, 128-bit security) via `poseidon-bls12381-circom` and `poseidon-bls12381`.
- **Domain separation:** Distinct constant tags (`1=identity`, `2=allowlist_leaf`, `3=nft_leaf`, `4=merkle_node`, `5=nullifier`) prevent leaf/node confusion and cross-purpose collisions.
- **Circuit constraints verified:**
  - `IsZero(identitySecret) == 0` (rejects trivial zero secret).
  - `DualMux` enforces `pathIndex * (1 - pathIndex) == 0` at every level of both Merkle trees (prevents non-binary selector forgery).
  - `allowlistMerkle.root === allowlistRoot` and `nftMerkle.root === nftRoot`.
  - `nftLeaf` binds `(identityCommitment, collectionId, tokenId, snapshotLedger)`.

## 3. Adversary Model & Mitigations

| Adversary / Attack Vector | Attempted Action | Mitigation in This System |
|---|---|---|
| **Non-allowlisted NFT holder** (e.g., Carol) | Owns an eligible NFT in the snapshot, attempts to prove dual eligibility without an allowlist entry. | Cannot satisfy `allowlistMerkle.root === allowlistRoot` for her `identityCommitment`; witness generation fails and any forged proof fails Groth16 pairing verification on-chain (`GateError::InvalidProof`). |
| **Allowlisted non-holder** (e.g., Dave) | Appears in the allowlist tree, owns no NFT in the snapshot. | Cannot satisfy `nftMerkle.root === nftRoot` for his `identityCommitment`; witness generation fails and forged proofs fail on-chain. |
| **Cross-identity credential mixer** | Combines Alice's allowlist leaf with Bob's NFT leaf. | Impossible without breaking Poseidon255 collision resistance: the circuit derives `identityCommitment` once from a single `identitySecret` and hashes it into both leaves. |
| **Proof / public-signal tamperer** | Modifies proof points (`a`, `b`, `c`), flips proof bytes, or submits an altered `nullifier` / `actionContext`. | `Groth16Verifier::verify_proof_embedded` returns `false` (or traps on off-curve bytes); `EligibilityGate` returns `GateError::InvalidProof` without mutating state. |
| **Forged-root / fake-VK attacker** | Generates a valid Groth16 proof for attacker-controlled Merkle roots or a wrong NFT collection ID, and submits it to `EligibilityGate`. | `EligibilityGate` never accepts Merkle roots, `collectionId`, `snapshotLedger`, or a VK from the caller. It constructs all 6 `pub_signals` from admin-published `SnapshotRecord` storage and invokes `verify_proof_embedded` (baked VK). |
| **Unauthorized context caller** | Submits a proof for an unapproved `actionContext`. | Rejected before verification with `GateError::UnauthorizedContext`. |
| **Replay attacker** | Resubmits a previously accepted valid proof (or generates a second proof with the same `identitySecret` and `actionContext`). | `nullifier` is deterministic per `(identitySecret, actionContext)`. Rejected with `GateError::NullifierAlreadyUsed` (explicitly distinct from `GateError::InvalidProof`). |
| **Stale snapshot user** | Attempts to use a snapshot after the admin revokes it. | Rejected with `GateError::SnapshotRevoked`. |
| **Non-admin contract upgrader / snapshot publisher** | Attempts to publish fake roots or upgrade verifier/gate WASM. | Blocked by `admin.require_auth()` on `publish_snapshot`, `revoke_snapshot`, `set_context_enabled`, and `upgrade`. |

## 4. Explicit Limitations & Non-Guarantees

Zero-knowledge proofs prove **only** that a private witness satisfies the arithmetic relation against the public inputs. They do **not** magically eliminate operational or network-layer assumptions:

1. **Snapshot staleness (not real-time NFT ownership):**
   - A valid proof demonstrates that the identity owned an eligible NFT **at `snapshotLedger`**, not necessarily at the exact ledger of submission.
   - If a participant transfers their NFT after `snapshotLedger`, they remain eligible under that snapshot until the admin calls `revoke_snapshot(snapshot_id)` and publishes a fresh snapshot.
2. **Trusted snapshot builder / issuer (MVP assumption):**
   - In this MVP, the admin/snapshot builder is trusted to faithfully read `nft_demo.owner_of(token_id)` at `snapshotLedger`, map each Stellar wallet to its registered `identityCommitment`, and publish the true Merkle roots.
   - A compromised admin could insert unauthorized commitments into a snapshot or withhold an eligible user.
   - *Note:* The snapshot builder still **never** learns any participant's `identitySecret`, so even a compromised builder cannot forge a proof on behalf of an honest participant's registered `identityCommitment` — though it could insert a *new* commitment it controls.
3. **Wallet-ownership binding model:**
   - The circuit proves knowledge of `identitySecret` corresponding to the registered `identityCommitment`. Binding `identityCommitment` to a Stellar Ed25519 wallet occurs during off-chain registration/attestation (e.g., signing a registration message with the Stellar wallet). The circuit itself does not verify Ed25519 signatures inside R1CS.
4. **Network and transaction-sender privacy (not full anonymity):**
   - While `EligibilityGate` never takes or emits the participant's wallet address or `tokenId`, the **Stellar transaction submitter (`--source`)** is visible on-chain.
   - If Alice submits `verify_and_claim` directly from the same funded wallet that holds NFT #101, an on-chain observer can trivially link the transaction sender to the claim.
   - Full transactional unlinkability requires a **relayer / fee-bump sponsor** or a fresh unlinked Stellar account submitting the proof.
5. **Development trusted setup (testnet only):**
   - `ctg zk build` runs a **single-party development Groth16 ceremony** (`dev-single-party`), where toxic waste is discarded locally only in software.
   - Production deployment on Stellar mainnet **must** use an audited multi-party computation (MPC) ceremony imported via `ctg zk import-ceremony` and verified via `ctg zk verify-ceremony` (Caatinga enforces this guardrail automatically on mainnet).
6. **Credential sharing / sybil identity:**
   - Cryptographic identity (`identitySecret`) is not a real-world person. Nothing prevents an eligible participant from deliberately sharing their `identitySecret` off-chain with another party.
7. **Small anonymity set in demo snapshots:**
   - With only 2–4 participants in a demo snapshot, timing correlation and small-set inference narrow practical privacy. Larger trees (increasing `DualEligibility(levels)` from `4` to e.g. `16` or `20`) enlarge the anonymity set without changing on-chain verification cost (Groth16 proof size and verification cost depend only on the 6 public signals, not tree depth).

