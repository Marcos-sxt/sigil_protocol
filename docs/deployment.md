# Reproducible Deployment & Verification Guide

## Prerequisites

- **Node.js** 22+ (tested on `v24.16.0`) and `npm`
- **Rust** 1.91.1+ with the `wasm32v1-none` target (`rustup target add wasm32v1-none`)
- **Stellar CLI** 23.0.0+ (tested on `27.0.0`)
- A funded Stellar **testnet** identity in Stellar CLI (e.g. `deployer`):
  ```bash
  stellar keys generate deployer --network testnet --fund
  ```
- **Circom 2 & snarkjs:** automatically downloaded and SHA-256-verified by `ctg zk build` into `~/.caatinga/zk-tools` on Linux/macOS.

## Live Stellar Testnet Deployment (Current)

All contract IDs and WASM checksums are version-controlled in [`caatinga.artifacts.json`](../caatinga.artifacts.json):

| Contract | Stellar Testnet Contract ID | WASM SHA-256 | Dependencies |
|---|---|---|---|
| `verifier` (`Groth16Verifier`, embedded VK) | `CBB6KI6UEICQEQO46R2IFTB7KQOIUT2GDTCKTQ6CNQQTOI4373BS4VN7` | `7293da97ebc75321b81f8c0ae23eae45348e427dd7035b15984e0ecb3b566554` | — |
| `nft_demo` (`NftDemoContract`) | `CD2GNEXT6L3SIII5NRCUBJE224IEOAC5P67CFPUUUINROX6K7IY4GUH7` | `0e83e7cc773f98a5ff22e7a2710cd7cbd29d26fa7b3446a9e2777e87876da48d` | — |
| `eligibility_gate` (`EligibilityGate`) | `CBAJN5YOGO77RJ3HWCKWOKPDOIKOLRH2LMMFHOZZZXVVDZKLSWOMDVTU` | `3211cc0bc53e715042fdcd1d0ada1ef5ebfa49ae518cac7357828477db3642b0` | `verifier`, `nft_demo` |

- **Initial verifier deploy WASM:** `ade7875e14d9019e5905f86a45e898b8b5626b35793bafb133b9dc63d93e4443` (minimal spike)
- **Upgraded in-place via `ctg upgrade verifier`:** `7293da97ebc75321b81f8c0ae23eae45348e427dd7035b15984e0ecb3b566554` (with `DualEligibility(4)` embedded VK in `contracts/verifier/src/vk.rs`)
- **Snapshot #1 published on `eligibility_gate`:**
  - `snapshotLedger`: `5885775`
  - `allowlistRoot`: `43166058818859761217153756974359879512183602695529200842597187909771921302245`
  - `nftRoot`: `24180089438005289399381615806891623684894588066348649326079363105093487838153`
  - `collectionId`: `33061429027931824509899548008811482692016684227444249605625885398019797443463` (`SHA-256(nft_demo contractId) mod Fr`)
  - `actionContext`: `11456435214569853801526826893625148251992032963456839365364000147945623895842` (`SHA-256("caatinga:dual-eligibility:claim:v1") mod Fr`)

## Full Reproduction From Scratch

```bash
# 1. Install dependencies
npm install

# 2. Check toolchain and testnet readiness
CAATINGA_SOURCE=deployer npm run doctor

# 3. Compile DualEligibility(4) over BLS12-381, run dev Groth16 setup,
#    and write the embedded verification key into contracts/verifier/src/vk.rs
npm run zk:build

# 4. Build all three Soroban contracts via Caatinga
npm run build

# 5. Run local Rust unit tests + Circom constraint tests
npm test

# 6. Deploy fresh instances to Stellar testnet via Caatinga
#    (uses --force if deploying your own fresh contract IDs; omit --force to keep existing)
npx ctg deploy --network testnet --source deployer --force

# 7. Mint demo NFTs (#101 Alice, #102 Bob, #103 Carol), read live on-chain
#    ownership, compute Poseidon-BLS12-381 Merkle trees, and publish Snapshot #1
CAATINGA_SOURCE=deployer npm run setup:demo

# 8. Run all 10 live Stellar testnet acceptance, rejection, and replay tests
CAATINGA_SOURCE=deployer npm run test:onchain
```

## Updating Only the Circuit / Embedded VK (In-Place Upgrade)

Because `contracts/verifier` implements an admin-gated `upgrade(new_wasm_hash)` entrypoint, you can update the embedded VK without changing contract IDs:

```bash
npm run zk:build
npx ctg build verifier
npx ctg upgrade verifier --network testnet --source deployer
npm run prove:alice
npm run zk:invoke
```

## Production Ceremony Note (Mainnet)

`ctg zk build` runs a single-party development ceremony suitable only for testnet. Before any mainnet deployment:
1. Run an audited multi-party ceremony for `circuits/main.circom`.
2. Import it with `npx ctg zk import-ceremony main --ceremony /path/to/ceremony-output`.
3. Verify it offline with `npx ctg zk verify-ceremony main`.
4. Re-embed the VK (`npx ctg zk build main --embed-vk`) and upgrade the verifier.

