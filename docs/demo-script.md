# Demo Video Script (Max 3 Minutes)

Run `CAATINGA_SOURCE=deployer npm run demo` (and optionally `CAATINGA_SOURCE=deployer npm run test:onchain`) during the recording.

## Timeline

1. **0:00 – 0:25 — Problem & Dual-Eligibility Predicate**
   - Explain the goal: prove `in_allowlist(identity) AND owns_eligible_nft(identity, collection, snapshot)` in a **single** BLS12-381 Groth16 proof on Stellar Soroban, without exposing the wallet, identity commitment, or NFT `tokenId`.
   - Highlight the core security invariant: the **same** private identity must satisfy both conditions, and the contract never trusts caller-supplied roots or VKs.

2. **0:25 – 0:55 — Original Circuit & Architecture**
   - Show [`circuits/main.circom`](../circuits/main.circom) (`DualEligibility(4)`, 3,148 constraints over BLS12-381 with domain-separated `Poseidon255`).
   - Point out the 19 private witness signals vs. 6 public signals (`nullifier`, `allowlistRoot`, `nftRoot`, `collectionId`, `snapshotLedger`, `actionContext`).
   - Show [`caatinga.config.ts`](../caatinga.config.ts) with the 3-contract dependency graph (`verifier`, `nft_demo`, `eligibility_gate`).

3. **0:55 – 1:25 — Caatinga Workflow & Live Testnet Artifacts**
   - Run `npx ctg status` and show [`caatinga.artifacts.json`](../caatinga.artifacts.json):
     - `verifier` (`CBB6K…4VN7`, upgraded in-place with `--embed-vk`),
     - `nft_demo` (`CD2GN…GUH7`),
     - `eligibility_gate` (`CBAJN…DVTU`, wired via `dependsOn`).
   - Briefly mention `npx ctg estimate verify main` (~61.9M CPU instructions, 15.5% of Soroban's 400M budget).

4. **1:25 – 2:10 — Live Proof Generation & On-Chain Verification**
   - Run `CAATINGA_SOURCE=deployer npm run demo`.
   - Show:
     1. `ctg zk prove main` generating Bob's proof for `allowlist AND NFT #102` (without putting `tokenId=102` or secret in `public.json`).
     2. `ctg zk invoke main --embed-vk` verifying directly against the embedded VK on Stellar testnet.
     3. **Tampered proof rejected on-chain** by `eligibility_gate` (`Error(Contract, #8)` = `InvalidProof`).
     4. **Valid proof accepted on-chain** in a live testnet transaction (`true`).

5. **2:10 – 2:35 — Replay Protection & Automated Test Suite**
   - Show step 5 of `npm run demo`: replaying the exact same valid proof is rejected on-chain with `Error(Contract, #7)` (`NullifierAlreadyUsed`), distinct from `InvalidProof`.
   - Show `npm run test:circuit` (8/8 constraint failures for non-allowlisted Carol, no-NFT Dave, Alice+Bob identity mismatch, wrong collection, etc.) and `npm run test:onchain` (10/10 passing).

6. **2:35 – 3:00 — Threat Model & Caatinga Friction Log**
   - State honest limitations from [`docs/threat-model.md`](./threat-model.md): snapshot staleness until revoked, trusted snapshot builder for MVP, dev single-party ceremony (testnet only), and tx-sender visibility without a relayer.
   - Mention 1–2 concrete items from [`docs/caatinga-friction-log.md`](./caatinga-friction-log.md) (e.g., `circom` missing `-l node_modules`, BLS12-381 Poseidon library discovery, and `ctg zk invoke --help` still labeling working `--embed-vk` as unsupported).

