import { defineConfig } from "@caatinga/core";

export default defineConfig({
  project: "zk-dual-eligibility",
  defaultNetwork: "testnet",
  contracts: {
    verifier: {
      path: "./contracts/verifier",
      wasm: "./contracts/verifier/target/wasm32v1-none/release/verifier.wasm",
      deployArgs: { admin: "${source.address}" },
    },
    nft_demo: {
      path: "./contracts/nft_demo",
      wasm: "./contracts/nft_demo/target/wasm32v1-none/release/nft_demo.wasm",
      deployArgs: {
        admin: "${source.address}",
        name: "Caatinga Founders Pass",
        symbol: "CFP",
      },
    },
    eligibility_gate: {
      path: "./contracts/eligibility_gate",
      wasm: "./contracts/eligibility_gate/target/wasm32v1-none/release/eligibility_gate.wasm",
      dependsOn: ["verifier", "nft_demo"],
      deployArgs: {
        admin: "${source.address}",
        verifier: "${contracts.verifier.contractId}",
        nft_contract: "${contracts.nft_demo.contractId}",
      },
    },
  },
  networks: {
    testnet: {
      rpcUrl: "https://soroban-testnet.stellar.org",
      networkPassphrase: "Test SDF Network ; September 2015",
    },
    mainnet: {
      rpcUrl: "https://mainnet.sorobanrpc.com",
      networkPassphrase: "Public Global Stellar Network ; September 2015",
    },
  },
  zk: {
    circuits: {
      main: {
        path: "./circuits",
        protocol: "groth16",
        curve: "bls12381",
        verifierContract: "verifier",
      },
    },
  },
});
