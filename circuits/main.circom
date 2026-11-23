pragma circom 2.1.6;

include "./merkle.circom";

// DualEligibility(levels):
// Proves in a single BLS12-381 Groth16 proof that the SAME private identity:
//   1. Is included in an authorized allowlist Merkle tree (`allowlistRoot`), AND
//   2. Owns an eligible NFT from `collectionId` at `snapshotLedger` (`nftRoot`),
// without revealing `identitySecret`, `identityCommitment`, `allowlistSalt`,
// `tokenId`, or either Merkle membership path.
//
// Also derives a deterministic context-scoped `nullifier` so the on-chain
// policy contract can prevent replay for a given `actionContext`.
template DualEligibility(levels) {
    // Domain separation tags (must match off-chain snapshot builder bit-for-bit)
    var DOMAIN_IDENTITY = 1;
    var DOMAIN_ALLOWLIST_LEAF = 2;
    var DOMAIN_NFT_LEAF = 3;
    var DOMAIN_NULLIFIER = 5;

    // --- Public inputs (authenticated on-chain by EligibilityGate) ---
    signal input allowlistRoot;
    signal input nftRoot;
    signal input collectionId;
    signal input snapshotLedger;
    signal input actionContext;

    // --- Private witness (never revealed on-chain) ---
    signal input identitySecret;
    signal input allowlistSalt;
    signal input tokenId;
    signal input allowlistPathElements[levels];
    signal input allowlistPathIndices[levels];
    signal input nftPathElements[levels];
    signal input nftPathIndices[levels];

    // --- Public output ---
    signal output nullifier;

    // 1. Reject trivial zero secret.
    component secretIsZero = IsZero();
    secretIsZero.in <== identitySecret;
    secretIsZero.out === 0;

    // 2. Derive a single identity commitment from the private secret.
    //    Binding BOTH leaves to this exact commitment prevents combining
    //    one participant's allowlist leaf with another participant's NFT leaf.
    component idHasher = Poseidon255(2);
    idHasher.in[0] <== DOMAIN_IDENTITY;
    idHasher.in[1] <== identitySecret;
    signal identityCommitment <== idHasher.out;

    // 3. Prove allowlist membership for `identityCommitment`.
    component allowlistLeafHasher = Poseidon255(3);
    allowlistLeafHasher.in[0] <== DOMAIN_ALLOWLIST_LEAF;
    allowlistLeafHasher.in[1] <== identityCommitment;
    allowlistLeafHasher.in[2] <== allowlistSalt;

    component allowlistMerkle = MerkleTreeRoot(levels);
    allowlistMerkle.leaf <== allowlistLeafHasher.out;
    for (var i = 0; i < levels; i++) {
        allowlistMerkle.pathElements[i] <== allowlistPathElements[i];
        allowlistMerkle.pathIndices[i] <== allowlistPathIndices[i];
    }
    allowlistMerkle.root === allowlistRoot;

    // 4. Prove eligible NFT ownership in the snapshot for the SAME `identityCommitment`,
    //    bound to `collectionId`, private `tokenId`, and `snapshotLedger`.
    component nftLeafHasher = Poseidon255(5);
    nftLeafHasher.in[0] <== DOMAIN_NFT_LEAF;
    nftLeafHasher.in[1] <== identityCommitment;
    nftLeafHasher.in[2] <== collectionId;
    nftLeafHasher.in[3] <== tokenId;
    nftLeafHasher.in[4] <== snapshotLedger;

    component nftMerkle = MerkleTreeRoot(levels);
    nftMerkle.leaf <== nftLeafHasher.out;
    for (var i = 0; i < levels; i++) {
        nftMerkle.pathElements[i] <== nftPathElements[i];
        nftMerkle.pathIndices[i] <== nftPathIndices[i];
    }
    nftMerkle.root === nftRoot;

    // 5. Derive deterministic action-scoped nullifier.
    component nullifierHasher = Poseidon255(3);
    nullifierHasher.in[0] <== DOMAIN_NULLIFIER;
    nullifierHasher.in[1] <== identitySecret;
    nullifierHasher.in[2] <== actionContext;
    nullifier <== nullifierHasher.out;
}

component main {public [allowlistRoot, nftRoot, collectionId, snapshotLedger, actionContext]} = DualEligibility(4);
