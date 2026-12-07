import { poseidon2, poseidon3 } from "poseidon-bls12381";

export const BLS12_381_FR_MODULUS =
  52435875175126190479447740508185965837690552500527637822603658699938581184513n;

export const DOMAIN_IDENTITY = 1n;
export const DOMAIN_NULLIFIER = 5n;

export function toField(value: bigint | number | string): bigint {
  const n = BigInt(value);
  const r = n % BLS12_381_FR_MODULUS;
  return r >= 0n ? r : r + BLS12_381_FR_MODULUS;
}

export async function stringToField(label: string): Promise<bigint> {
  const data = new TextEncoder().encode(label);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(hashBuffer);
  let hex = "";
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, "0");
  }
  return toField(BigInt("0x" + hex));
}

export function deriveIdentityCommitment(identitySecret: bigint | string): bigint {
  const secret = toField(identitySecret);
  if (secret === 0n) {
    throw new Error("identitySecret must be non-zero");
  }
  return poseidon2([DOMAIN_IDENTITY, secret]);
}

export function deriveNullifier(
  identitySecret: bigint | string,
  actionContext: bigint | string
): bigint {
  return poseidon3([DOMAIN_NULLIFIER, toField(identitySecret), toField(actionContext)]);
}

export interface SnapshotMerkleProof {
  index: number;
  leaf: string;
  pathElements: string[];
  pathIndices: number[];
  tokenId?: number;
}

export interface PublicSnapshot {
  network: string;
  snapshotId: number;
  snapshotLedger: number;
  contracts: {
    verifier: string;
    nft_demo: string;
    eligibility_gate: string;
  };
  collectionId: string;
  actionContextLabel: string;
  actionContext: string;
  treeDepth: number;
  allowlistRoot: string;
  nftRoot: string;
  allowlistProofs: Record<string, SnapshotMerkleProof>;
  nftProofs: Record<string, SnapshotMerkleProof>;
}

export interface DemoPersona {
  id: "alice" | "bob" | "carol" | "dave" | "impostor";
  displayName: string;
  maskTitle: string;
  allowlistLabel: string;
  nftLabel: string;
  expectedOutcome: "valid" | "invalid-witness";
  summary: string;
  secretLabel: string;
  saltLabel: string;
  allowlistSourceKey: "alice" | "bob" | "dave" | null;
  nftSourceKey: "alice" | "bob" | "carol" | null;
}

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    id: "alice",
    displayName: "Guest I — Lady Obsidian",
    maskTitle: "Platinum #101",
    allowlistLabel: "Listed",
    nftLabel: "Holds Platinum #101",
    expectedOutcome: "valid",
    summary: "Appears on the private guest list and holds Platinum credential #101 at snapshot ledger.",
    secretLabel: "demo-only-secret:alice:v1",
    saltLabel: "demo-only-salt:alice:v1",
    allowlistSourceKey: "alice",
    nftSourceKey: "alice",
  },
  {
    id: "bob",
    displayName: "Guest II — Aurelian Mask",
    maskTitle: "Platinum #102",
    allowlistLabel: "Listed",
    nftLabel: "Holds Platinum #102",
    expectedOutcome: "valid",
    summary: "Appears on the private guest list and holds Platinum credential #102 at snapshot ledger.",
    secretLabel: "demo-only-secret:bob:v1",
    saltLabel: "demo-only-salt:bob:v1",
    allowlistSourceKey: "bob",
    nftSourceKey: "bob",
  },
  {
    id: "carol",
    displayName: "Guest III — Crimson Velvet",
    maskTitle: "Platinum #103 (Unlisted)",
    allowlistLabel: "Not on list",
    nftLabel: "Holds Platinum #103",
    expectedOutcome: "invalid-witness",
    summary: "Holds Platinum #103, but lacks a guest-list leaf. Local circuit witness generation rejects the claim.",
    secretLabel: "demo-only-secret:carol:v1",
    saltLabel: "demo-only-salt:carol:v1",
    allowlistSourceKey: null,
    nftSourceKey: "carol",
  },
  {
    id: "dave",
    displayName: "Guest IV — Silver Domino",
    maskTitle: "No Platinum NFT",
    allowlistLabel: "Listed",
    nftLabel: "None in snapshot",
    expectedOutcome: "invalid-witness",
    summary: "Included on the guest list, but holds no Platinum NFT at snapshot ledger. Circuit constraints reject.",
    secretLabel: "demo-only-secret:dave:v1",
    saltLabel: "demo-only-salt:dave:v1",
    allowlistSourceKey: "dave",
    nftSourceKey: null,
  },
  {
    id: "impostor",
    displayName: "Guest V — Forged Pair",
    maskTitle: "Mismatched Credentials",
    allowlistLabel: "Alice leaf",
    nftLabel: "Bob NFT #102",
    expectedOutcome: "invalid-witness",
    summary: "Attempts to combine Alice's allowlist leaf with Bob's NFT leaf. Single-identity binding rejects.",
    secretLabel: "demo-only-secret:alice:v1",
    saltLabel: "demo-only-salt:alice:v1",
    allowlistSourceKey: "alice",
    nftSourceKey: "bob",
  },
];

export interface CircuitWitnessInput {
  allowlistRoot: string;
  nftRoot: string;
  collectionId: string;
  snapshotLedger: string;
  actionContext: string;
  identitySecret: string;
  allowlistSalt: string;
  tokenId: string;
  allowlistPathElements: string[];
  allowlistPathIndices: number[];
  nftPathElements: string[];
  nftPathIndices: number[];
}

export async function buildPersonaCircuitInput(
  persona: DemoPersona,
  snapshot: PublicSnapshot,
  actionContext: string
): Promise<{
  input: CircuitWitnessInput;
  expectedNullifier: string;
  identityCommitment: string;
  hasMissingBranch: boolean;
}> {
  const identitySecret = await stringToField(persona.secretLabel);
  const allowlistSalt = await stringToField(persona.saltLabel);
  const identityCommitment = deriveIdentityCommitment(identitySecret);
  const expectedNullifier = deriveNullifier(identitySecret, actionContext);

  const fallbackAllow = snapshot.allowlistProofs.alice;
  const fallbackNft = snapshot.nftProofs.alice;

  const allowBranch = persona.allowlistSourceKey
    ? snapshot.allowlistProofs[persona.allowlistSourceKey]
    : fallbackAllow;
  const nftBranch = persona.nftSourceKey
    ? snapshot.nftProofs[persona.nftSourceKey]
    : fallbackNft;

  const hasMissingBranch = !persona.allowlistSourceKey || !persona.nftSourceKey;

  return {
    input: {
      allowlistRoot: toField(snapshot.allowlistRoot).toString(),
      nftRoot: toField(snapshot.nftRoot).toString(),
      collectionId: toField(snapshot.collectionId).toString(),
      snapshotLedger: BigInt(snapshot.snapshotLedger).toString(),
      actionContext: toField(actionContext).toString(),
      identitySecret: identitySecret.toString(),
      allowlistSalt: allowlistSalt.toString(),
      tokenId: BigInt(nftBranch.tokenId ?? 0).toString(),
      allowlistPathElements: allowBranch.pathElements.map((x) => toField(x).toString()),
      allowlistPathIndices: allowBranch.pathIndices.map((x) => Number(x)),
      nftPathElements: nftBranch.pathElements.map((x) => toField(x).toString()),
      nftPathIndices: nftBranch.pathIndices.map((x) => Number(x)),
    },
    expectedNullifier: expectedNullifier.toString(),
    identityCommitment: identityCommitment.toString(),
    hasMissingBranch,
  };
}

