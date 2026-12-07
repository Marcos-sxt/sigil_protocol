pragma circom 2.1.6;

include "../node_modules/poseidon-bls12381-circom/circuits/poseidon255.circom";

// Checks whether `in == 0`. Outputs 1 if zero, 0 otherwise.
template IsZero() {
    signal input in;
    signal output out;

    signal inv;
    inv <-- in != 0 ? 1 / in : 0;

    out <== -in * inv + 1;
    in * out === 0;
}

// Binary selector multiplexer for a single Merkle tree level.
// Enforces pathIndex in {0, 1}.
//   pathIndex == 0 => out = [in[0], in[1]]
//   pathIndex == 1 => out = [in[1], in[0]]
template DualMux() {
    signal input in[2];
    signal input s;
    signal output out[2];

    // Enforce booleanity so prover cannot forge paths with non-binary selectors.
    s * (1 - s) === 0;

    out[0] <== (in[1] - in[0]) * s + in[0];
    out[1] <== (in[0] - in[1]) * s + in[1];
}

// Computes a domain-separated Poseidon255 Merkle root over BLS12-381 Fr.
// Each internal node is hashed as Poseidon255(3)(DOMAIN_MERKLE_NODE, left, right).
template MerkleTreeRoot(levels) {
    signal input leaf;
    signal input pathElements[levels];
    signal input pathIndices[levels];
    signal output root;

    var DOMAIN_MERKLE_NODE = 4;

    component selectors[levels];
    component hashers[levels];

    signal hashes[levels + 1];
    hashes[0] <== leaf;

    for (var i = 0; i < levels; i++) {
        selectors[i] = DualMux();
        selectors[i].in[0] <== hashes[i];
        selectors[i].in[1] <== pathElements[i];
        selectors[i].s <== pathIndices[i];

        hashers[i] = Poseidon255(3);
        hashers[i].in[0] <== DOMAIN_MERKLE_NODE;
        hashers[i].in[1] <== selectors[i].out[0];
        hashers[i].in[2] <== selectors[i].out[1];

        hashes[i + 1] <== hashers[i].out;
    }

    root <== hashes[levels];
}

