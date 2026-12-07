import { createHash } from "node:crypto";
import { poseidon2, poseidon3, poseidon5 } from "poseidon-bls12381";

// BLS12-381 scalar field modulus Fr
export const BLS12_381_FR_MODULUS =
  52435875175126190479447740508185965837690552500527637822603658699938581184513n;

export const TREE_DEPTH = 4;
export const MAX_LEAVES = 1 << TREE_DEPTH; // 16

export const DOMAIN_IDENTITY = 1n;
export const DOMAIN_ALLOWLIST_LEAF = 2n;
export const DOMAIN_NFT_LEAF = 3n;
export const DOMAIN_MERKLE_NODE = 4n;
export const DOMAIN_NULLIFIER = 5n;

export function toField(value) {
  const n = BigInt(value);
  const r = n % BLS12_381_FR_MODULUS;
  return r >= 0n ? r : r + BLS12_381_FR_MODULUS;
}

/**
 * Deterministically maps an arbitrary UTF-8 string (e.g. a Soroban contract ID
 * or action context label) into BLS12-381 Fr via SHA-256 mod r.
 */
export function stringToField(label) {
  const digest = createHash("sha256").update(label, "utf8").digest("hex");
  return toField(BigInt("0x" + digest));
}

export function deriveIdentityCommitment(identitySecret) {
  const secret = toField(identitySecret);
  if (secret === 0n) {
    throw new Error("identitySecret must be non-zero");
  }
  return poseidon2([DOMAIN_IDENTITY, secret]);
}

export function hashAllowlistLeaf(identityCommitment, allowlistSalt) {
  return poseidon3([
    DOMAIN_ALLOWLIST_LEAF,
    toField(identityCommitment),
    toField(allowlistSalt),
  ]);
}

export function hashNftLeaf(identityCommitment, collectionId, tokenId, snapshotLedger) {
  return poseidon5([
    DOMAIN_NFT_LEAF,
    toField(identityCommitment),
    toField(collectionId),
    toField(tokenId),
    toField(snapshotLedger),
  ]);
}

export function hashMerkleNode(left, right) {
  return poseidon3([DOMAIN_MERKLE_NODE, toField(left), toField(right)]);
}

export function deriveNullifier(identitySecret, actionContext) {
  return poseidon3([DOMAIN_NULLIFIER, toField(identitySecret), toField(actionContext)]);
}

/**
 * Fixed-depth binary Merkle tree using domain-separated Poseidon255 over BLS12-381 Fr.
 * Unused leaf slots are deterministically padded with zero hashes.
 */
export class PoseidonMerkleTree {
  constructor(leaves, depth = TREE_DEPTH) {
    this.depth = depth;
    const capacity = 1 << depth;
    if (leaves.length > capacity) {
      throw new Error(`Too many leaves (${leaves.length}) for depth ${depth} (max ${capacity})`);
    }

    // Pad unused leaves with 0n
    const layer0 = new Array(capacity).fill(0n);
    for (let i = 0; i < leaves.length; i++) {
      layer0[i] = toField(leaves[i]);
    }

    this.layers = [layer0];
    let current = layer0;
    for (let level = 0; level < depth; level++) {
      const next = new Array(current.length >> 1);
      for (let i = 0; i < next.length; i++) {
        next[i] = hashMerkleNode(current[2 * i], current[2 * i + 1]);
      }
      this.layers.push(next);
      current = next;
    }
  }

  get root() {
    return this.layers[this.depth][0];
  }

  getProof(leafIndex) {
    if (leafIndex < 0 || leafIndex >= 1 << this.depth) {
      throw new Error(`Leaf index ${leafIndex} out of range for depth ${this.depth}`);
    }
    const pathElements = [];
    const pathIndices = [];
    let idx = leafIndex;
    for (let level = 0; level < this.depth; level++) {
      const isRight = idx & 1;
      const siblingIdx = isRight ? idx - 1 : idx + 1;
      pathElements.push(this.layers[level][siblingIdx]);
      pathIndices.push(isRight);
      idx >>= 1;
    }
    return { pathElements, pathIndices };
  }
}

export function buildCircuitInput({
  allowlistRoot,
  nftRoot,
  collectionId,
  snapshotLedger,
  actionContext,
  identitySecret,
  allowlistSalt,
  tokenId,
  allowlistPathElements,
  allowlistPathIndices,
  nftPathElements,
  nftPathIndices,
}) {
  return {
    allowlistRoot: toField(allowlistRoot).toString(),
    nftRoot: toField(nftRoot).toString(),
    collectionId: toField(collectionId).toString(),
    snapshotLedger: BigInt(snapshotLedger).toString(),
    actionContext: toField(actionContext).toString(),
    identitySecret: toField(identitySecret).toString(),
    allowlistSalt: toField(allowlistSalt).toString(),
    tokenId: BigInt(tokenId).toString(),
    allowlistPathElements: allowlistPathElements.map((x) => toField(x).toString()),
    allowlistPathIndices: allowlistPathIndices.map((x) => Number(x)),
    nftPathElements: nftPathElements.map((x) => toField(x).toString()),
    nftPathIndices: nftPathIndices.map((x) => Number(x)),
  };
}

