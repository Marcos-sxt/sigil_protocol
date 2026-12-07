import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  TREE_DEPTH,
  deriveIdentityCommitment,
  hashAllowlistLeaf,
  hashNftLeaf,
  deriveNullifier,
  PoseidonMerkleTree,
  buildCircuitInput,
  stringToField,
} from "./lib/crypto.mjs";
import { PROJECT_ROOT } from "./lib/stellar.mjs";

const SNARKJS = path.join(
  os.homedir(),
  ".caatinga/zk-tools/snarkjs-0.7.5/node_modules/.bin/snarkjs"
);
const ARTIFACTS_DIR = path.join(PROJECT_ROOT, ".artifacts/zk/main");
const WASM_PATH = path.join(ARTIFACTS_DIR, "main_js/main.wasm");
const ZKEY_PATH = path.join(ARTIFACTS_DIR, "circuit_final.zkey");
const VK_PATH = path.join(ARTIFACTS_DIR, "verification_key.json");

function tryProve(inputObj) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zk-dual-test-"));
  const inFile = path.join(tmpDir, "input.json");
  const proofFile = path.join(tmpDir, "proof.json");
  const pubFile = path.join(tmpDir, "public.json");
  fs.writeFileSync(inFile, JSON.stringify(inputObj));

  try {
    execFileSync(
      SNARKJS,
      ["groth16", "fullprove", inFile, WASM_PATH, ZKEY_PATH, proofFile, pubFile],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    const verifyOut = execFileSync(
      SNARKJS,
      ["groth16", "verify", VK_PATH, pubFile, proofFile],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    const proof = JSON.parse(fs.readFileSync(proofFile, "utf8"));
    const publicSignals = JSON.parse(fs.readFileSync(pubFile, "utf8"));
    return { ok: true, verified: verifyOut.includes("OK!"), proof, publicSignals };
  } catch (err) {
    return {
      ok: false,
      verified: false,
      error: (err.stderr || err.stdout || err.message).toString(),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function main() {
  for (const p of [WASM_PATH, ZKEY_PATH, VK_PATH]) {
    if (!fs.existsSync(p)) {
      throw new Error(`Missing circuit artifact ${p}. Run \`npx ctg zk build main --embed-vk\` first.`);
    }
  }

  const secretAlice = stringToField("unit-secret-alice");
  const saltAlice = stringToField("unit-salt-alice");
  const secretBob = stringToField("unit-secret-bob");
  const saltBob = stringToField("unit-salt-bob");
  const secretCarol = stringToField("unit-secret-carol"); // has NFT, not allowlisted
  const saltCarol = stringToField("unit-salt-carol");
  const secretDave = stringToField("unit-secret-dave"); // allowlisted, no NFT
  const saltDave = stringToField("unit-salt-dave");

  const idAlice = deriveIdentityCommitment(secretAlice);
  const idBob = deriveIdentityCommitment(secretBob);
  const idCarol = deriveIdentityCommitment(secretCarol);
  const idDave = deriveIdentityCommitment(secretDave);

  const collectionId = stringToField("collection-alpha");
  const wrongCollectionId = stringToField("collection-beta");
  const snapshotLedger = 250000n;
  const actionContext = stringToField("action:claim:v1");

  const allowTree = new PoseidonMerkleTree(
    [
      hashAllowlistLeaf(idAlice, saltAlice),
      hashAllowlistLeaf(idBob, saltBob),
      hashAllowlistLeaf(idDave, saltDave),
    ],
    TREE_DEPTH
  );

  const nftTree = new PoseidonMerkleTree(
    [
      hashNftLeaf(idAlice, collectionId, 101n, snapshotLedger),
      hashNftLeaf(idBob, collectionId, 102n, snapshotLedger),
      hashNftLeaf(idCarol, collectionId, 103n, snapshotLedger),
    ],
    TREE_DEPTH
  );

  const allowAlice = allowTree.getProof(0);
  const nftAlice = nftTree.getProof(0);
  const allowBob = allowTree.getProof(1);
  const nftBob = nftTree.getProof(1);
  const nftCarol = nftTree.getProof(2);
  const allowDave = allowTree.getProof(2);

  const tests = [
    {
      name: "valid_eligible (Alice)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger,
            actionContext,
            identitySecret: secretAlice,
            allowlistSalt: saltAlice,
            tokenId: 101n,
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: allowAlice.pathIndices,
            nftPathElements: nftAlice.pathElements,
            nftPathIndices: nftAlice.pathIndices,
          })
        );
        assert.equal(res.ok, true, "Alice proof should succeed");
        assert.equal(res.verified, true, "Alice proof should verify");
        assert.equal(res.publicSignals.length, 6);
        assert.equal(res.publicSignals[0], deriveNullifier(secretAlice, actionContext).toString());
        assert.equal(res.publicSignals[1], allowTree.root.toString());
        assert.equal(res.publicSignals[2], nftTree.root.toString());
        assert.equal(res.publicSignals[3], collectionId.toString());
        assert.equal(res.publicSignals[4], snapshotLedger.toString());
        assert.equal(res.publicSignals[5], actionContext.toString());
      },
    },
    {
      name: "not_allowlisted (Carol owns NFT #103, not in allowlist)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger,
            actionContext,
            identitySecret: secretCarol,
            allowlistSalt: saltCarol,
            tokenId: 103n,
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: allowAlice.pathIndices,
            nftPathElements: nftCarol.pathElements,
            nftPathIndices: nftCarol.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Non-allowlisted participant must fail witness constraints");
      },
    },
    {
      name: "no_eligible_nft (Dave is allowlisted, owns no NFT)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger,
            actionContext,
            identitySecret: secretDave,
            allowlistSalt: saltDave,
            tokenId: 101n,
            allowlistPathElements: allowDave.pathElements,
            allowlistPathIndices: allowDave.pathIndices,
            nftPathElements: nftAlice.pathElements,
            nftPathIndices: nftAlice.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Participant without eligible NFT must fail constraints");
      },
    },
    {
      name: "identity_mismatch (Alice allowlist credential + Bob NFT branch)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger,
            actionContext,
            identitySecret: secretAlice,
            allowlistSalt: saltAlice,
            tokenId: 102n, // Bob's token
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: allowAlice.pathIndices,
            nftPathElements: nftBob.pathElements,
            nftPathIndices: nftBob.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Cross-identity credential mixing must fail constraints");
      },
    },
    {
      name: "wrong_collection (NFT leaf does not match collectionId)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId: wrongCollectionId,
            snapshotLedger,
            actionContext,
            identitySecret: secretAlice,
            allowlistSalt: saltAlice,
            tokenId: 101n,
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: allowAlice.pathIndices,
            nftPathElements: nftAlice.pathElements,
            nftPathIndices: nftAlice.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Wrong collectionId must fail constraints");
      },
    },
    {
      name: "wrong_snapshot_ledger (NFT leaf does not match snapshotLedger)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger: snapshotLedger + 1n,
            actionContext,
            identitySecret: secretAlice,
            allowlistSalt: saltAlice,
            tokenId: 101n,
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: allowAlice.pathIndices,
            nftPathElements: nftAlice.pathElements,
            nftPathIndices: nftAlice.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Wrong snapshotLedger must fail constraints");
      },
    },
    {
      name: "zero_secret (identitySecret = 0 rejected)",
      run: () => {
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger,
            actionContext,
            identitySecret: 0n,
            allowlistSalt: saltAlice,
            tokenId: 101n,
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: allowAlice.pathIndices,
            nftPathElements: nftAlice.pathElements,
            nftPathIndices: nftAlice.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Zero identitySecret must fail IsZero constraint");
      },
    },
    {
      name: "non_binary_path_index (DualMux rejects pathIndex = 2)",
      run: () => {
        const badIndices = [...allowAlice.pathIndices];
        badIndices[0] = 2;
        const res = tryProve(
          buildCircuitInput({
            allowlistRoot: allowTree.root,
            nftRoot: nftTree.root,
            collectionId,
            snapshotLedger,
            actionContext,
            identitySecret: secretAlice,
            allowlistSalt: saltAlice,
            tokenId: 101n,
            allowlistPathElements: allowAlice.pathElements,
            allowlistPathIndices: badIndices,
            nftPathElements: nftAlice.pathElements,
            nftPathIndices: nftAlice.pathIndices,
          })
        );
        assert.equal(res.ok, false, "Non-binary path index must fail DualMux constraint");
      },
    },
  ];

  console.log("Running DualEligibility(4) BLS12-381 circuit test suite...\n");
  let passed = 0;
  for (const t of tests) {
    t.run();
    passed++;
    console.log(`  PASS: ${t.name}`);
  }
  console.log(`\nAll ${passed}/${tests.length} circuit tests passed.`);
}

main();

