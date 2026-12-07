import artifacts from "@/generated/artifacts.json";

export const TESTNET_CONFIG = {
  network: "testnet",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  explorerBase: "https://stellar.expert/explorer/testnet",
} as const;

const testnetContracts = artifacts.networks.testnet.contracts;

export const CONTRACTS = {
  verifier: testnetContracts.verifier.contractId,
  nftDemo: testnetContracts.nft_demo.contractId,
  eligibilityGate: testnetContracts.eligibility_gate.contractId,
  adminAddress: testnetContracts.eligibility_gate.resolvedDeployArgs.admin,
  verifierWasmHash: testnetContracts.verifier.wasmHash,
  nftWasmHash: testnetContracts.nft_demo.wasmHash,
  gateWasmHash: testnetContracts.eligibility_gate.wasmHash,
} as const;

export interface ChamberOption {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  expectedEnabled: boolean;
}

export const MASQUERADE_CHAMBERS: ChamberOption[] = [
  {
    id: "grand-ball",
    label: "masquerade:grand-ball:v3",
    title: "Grand Ballroom",
    subtitle: "Primary Masquerade admission context on Stellar Testnet.",
    expectedEnabled: true,
  },
  {
    id: "velvet-salon",
    label: "masquerade:velvet-salon:v3",
    title: "Velvet Salon",
    subtitle: "Secondary chamber context for repeating live acceptance demos.",
    expectedEnabled: true,
  },
  {
    id: "midnight-gallery",
    label: "masquerade:midnight-gallery:v3",
    title: "Midnight Gallery",
    subtitle: "Late-evening gallery context enabled on EligibilityGate.",
    expectedEnabled: true,
  },
  {
    id: "canonical-v1",
    label: "caatinga:dual-eligibility:claim:v1",
    title: "Protocol Canonical Context",
    subtitle: "Original snapshot context used by the CLI E2E verification suite.",
    expectedEnabled: true,
  },
  {
    id: "vault-restricted",
    label: "masquerade:vault-restricted:v1",
    title: "Restricted Vault",
    subtitle: "Disabled context on-chain; demonstrates Error #6 (UnauthorizedContext).",
    expectedEnabled: false,
  },
];

export const GATE_ERROR_MAP: Record<
  number,
  { name: string; headline: string; recovery: string }
> = {
  1: {
    name: "AdminNotSet",
    headline: "Gate administrator is not initialized.",
    recovery: "Verify the EligibilityGate deployment parameters.",
  },
  2: {
    name: "VerifierNotSet",
    headline: "Groth16 verifier address is missing.",
    recovery: "Check contract wiring in caatinga.artifacts.json.",
  },
  3: {
    name: "SnapshotNotFound",
    headline: "Snapshot does not exist on-chain.",
    recovery: "Publish the snapshot via setup-demo-state.mjs or select Snapshot #1.",
  },
  4: {
    name: "SnapshotRevoked",
    headline: "This invitation snapshot has been revoked by the organizer.",
    recovery: "Switch to an active snapshot published on EligibilityGate.",
  },
  5: {
    name: "SnapshotAlreadyExists",
    headline: "Snapshot ID already exists.",
    recovery: "Increment the snapshot ID before publishing.",
  },
  6: {
    name: "UnauthorizedContext",
    headline: "This chamber context is not authorized on-chain.",
    recovery: "Select an enabled Masquerade chamber or enable it as the organizer.",
  },
  7: {
    name: "NullifierAlreadyUsed",
    headline: "This invitation has already been redeemed.",
    recovery:
      "Replay protection blocked reuse for this identity and chamber. Switch to another identity or enabled chamber.",
  },
  8: {
    name: "InvalidProof",
    headline: "Admission denied. The zero-knowledge proof is invalid.",
    recovery:
      "Groth16 pairing verification rejected the proof on-chain; the nullifier was not consumed.",
  },
};

