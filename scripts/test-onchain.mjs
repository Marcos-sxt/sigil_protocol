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
import {
  PROJECT_ROOT,
  NETWORK,
  SOURCE,
  getContractId,
  invokeSoroban,
  parseSorobanJson,
  snarkjsProofToSorobanArg,
} from "./lib/stellar.mjs";

const SNARKJS = path.join(
  os.homedir(),
  ".caatinga/zk-tools/snarkjs-0.7.5/node_modules/.bin/snarkjs"
);
const ARTIFACTS_DIR = path.join(PROJECT_ROOT, ".artifacts/zk/main");
const WASM_PATH = path.join(ARTIFACTS_DIR, "main_js/main.wasm");
const ZKEY_PATH = path.join(ARTIFACTS_DIR, "circuit_final.zkey");

function proveCustomInput(inputObj) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zk-onchain-prove-"));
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
    return {
      proof: JSON.parse(fs.readFileSync(proofFile, "utf8")),
      publicSignals: JSON.parse(fs.readFileSync(pubFile, "utf8")),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Produces a syntactically well-formed but cryptographically invalid BLS12-381
 * proof by swapping valid G1 points (proof.a <-> proof.c) so points remain valid
 * curve elements while the Groth16 pairing equation fails cleanly with `false`.
 */
function tamperProofSwapAC(sorobanProof) {
  return {
    a: sorobanProof.c,
    b: sorobanProof.b,
    c: sorobanProof.a,
  };
}

/**
 * Corrupts a byte inside proof.a hex (likely off-curve or invalid pairing),
 * testing rejection of raw byte tampering as well.
 */
function tamperProofFlipByte(sorobanProof) {
  const hex = sorobanProof.a;
  const lastByte = parseInt(hex.slice(-2), 16) ^ 0x01;
  return {
    a: hex.slice(0, -2) + lastByte.toString(16).padStart(2, "0"),
    b: sorobanProof.b,
    c: sorobanProof.c,
  };
}

function assertContractError(result, expectedCode, label) {
  assert.equal(result.ok, false, `${label}: expected on-chain rejection, got ok (${result.stdout})`);
  const combined = `${result.stderr}\n${result.stdout}`;
  assert.ok(
    combined.includes(`Error(Contract, #${expectedCode})`),
    `${label}: expected Error(Contract, #${expectedCode}), got:\n${combined}`
  );
}

function main() {
  const snapshotPath = path.join(PROJECT_ROOT, ".artifacts/demo/snapshot.json");
  const secretsPath = path.join(PROJECT_ROOT, ".artifacts/demo/demo-secrets.json");
  if (!fs.existsSync(snapshotPath) || !fs.existsSync(secretsPath)) {
    throw new Error("Missing demo snapshot. Run `node scripts/setup-demo-state.mjs` first.");
  }

  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  const secrets = JSON.parse(fs.readFileSync(secretsPath, "utf8"));

  const verifierId = getContractId("verifier");
  const gateId = getContractId("eligibility_gate");

  console.log(`Running live Stellar ${NETWORK} on-chain ZK tests...`);
  console.log(`  verifier:         ${verifierId}`);
  console.log(`  eligibility_gate: ${gateId}`);
  console.log(`  snapshotId:       ${snapshot.snapshotId}\n`);

  // Build Alice's valid proof using Caatinga CLI (`ctg zk prove main`)
  const alice = secrets.alice;
  const aliceAllow = snapshot.allowlistProofs.alice;
  const aliceNft = snapshot.nftProofs.alice;

  const aliceInput = buildCircuitInput({
    allowlistRoot: snapshot.allowlistRoot,
    nftRoot: snapshot.nftRoot,
    collectionId: snapshot.collectionId,
    snapshotLedger: snapshot.snapshotLedger,
    actionContext: snapshot.actionContext,
    identitySecret: alice.identitySecret,
    allowlistSalt: alice.allowlistSalt,
    tokenId: aliceNft.tokenId,
    allowlistPathElements: aliceAllow.pathElements,
    allowlistPathIndices: aliceAllow.pathIndices,
    nftPathElements: aliceNft.pathElements,
    nftPathIndices: aliceNft.pathIndices,
  });
  fs.writeFileSync(
    path.join(PROJECT_ROOT, "circuits/input.json"),
    JSON.stringify(aliceInput, null, 2)
  );
  execFileSync("npx", ["ctg", "zk", "prove", "main"], {
    cwd: PROJECT_ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const aliceProofJson = JSON.parse(
    fs.readFileSync(path.join(ARTIFACTS_DIR, "proof.json"), "utf8")
  );
  const alicePublicSignals = JSON.parse(
    fs.readFileSync(path.join(ARTIFACTS_DIR, "public.json"), "utf8")
  );
  const aliceSorobanProof = snarkjsProofToSorobanArg(aliceProofJson);
  const aliceNullifier = alicePublicSignals[0];

  // --- TEST 1: Caatinga native `ctg zk invoke main --embed-vk` on testnet ---
  {
    const out = execFileSync(
      "npx",
      ["ctg", "zk", "invoke", "main", "--embed-vk", "--network", NETWORK, "--source", SOURCE],
      { cwd: PROJECT_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    assert.ok(out.includes("Proof verified"), `Expected ctg zk invoke success, got: ${out}`);
    console.log("  PASS [1/10]: ctg zk invoke main --embed-vk accepted valid proof on Stellar testnet");
  }

  // --- TEST 2: Direct verifier rejects tampered proof (swapped valid G1 points -> pairing returns false) ---
  {
    const badProof = tamperProofSwapAC(aliceSorobanProof);
    const res = invokeSoroban({
      contractId: verifierId,
      method: "verify_proof_embedded",
      args: [
        "--proof",
        JSON.stringify(badProof),
        "--pub_signals",
        JSON.stringify(alicePublicSignals),
      ],
      send: false,
    });
    assert.equal(res.ok, true, `Expected clean boolean false, got error: ${res.stderr}`);
    assert.equal(res.stdout, "false", `Expected verifier to return false, got: ${res.stdout}`);
    console.log("  PASS [2/10]: verifier.verify_proof_embedded rejected tampered proof (swapped G1 points -> false)");
  }

  // --- TEST 3: Direct verifier rejects raw corrupted proof bytes ---
  {
    const badBytesProof = tamperProofFlipByte(aliceSorobanProof);
    const res = invokeSoroban({
      contractId: verifierId,
      method: "verify_proof_embedded",
      args: [
        "--proof",
        JSON.stringify(badBytesProof),
        "--pub_signals",
        JSON.stringify(alicePublicSignals),
      ],
      send: false,
    });
    assert.ok(
      !res.ok || res.stdout === "false",
      `Expected corrupted proof bytes to be rejected on-chain, got: ok=${res.ok} stdout=${res.stdout}`
    );
    console.log("  PASS [3/10]: verifier.verify_proof_embedded rejected flipped proof byte on-chain");
  }

  // --- TEST 4: Direct verifier rejects altered public signal ---
  {
    const badSignals = [...alicePublicSignals];
    badSignals[0] = (BigInt(badSignals[0]) + 1n).toString();
    const res = invokeSoroban({
      contractId: verifierId,
      method: "verify_proof_embedded",
      args: [
        "--proof",
        JSON.stringify(aliceSorobanProof),
        "--pub_signals",
        JSON.stringify(badSignals),
      ],
      send: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.stdout, "false", `Expected false for altered public signal, got: ${res.stdout}`);
    console.log("  PASS [4/10]: verifier.verify_proof_embedded rejected altered public signal (false)");
  }

  // --- TEST 5: EligibilityGate rejects tampered proof with InvalidProof (#8) and mutates NO state ---
  {
    const badProof = tamperProofSwapAC(aliceSorobanProof);
    const res = invokeSoroban({
      contractId: gateId,
      method: "verify_and_claim",
      args: [
        "--snapshot_id",
        String(snapshot.snapshotId),
        "--action_context",
        snapshot.actionContext,
        "--nullifier",
        aliceNullifier,
        "--proof",
        JSON.stringify(badProof),
      ],
      send: false,
    });
    assertContractError(res, 8, "gate tampered proof");

    const usedCheck = invokeSoroban({
      contractId: gateId,
      method: "is_nullifier_used",
      args: [
        "--action_context",
        snapshot.actionContext,
        "--nullifier",
        aliceNullifier,
      ],
      send: false,
    });
    assert.equal(usedCheck.ok, true);
    assert.equal(usedCheck.stdout, "false", "Nullifier must NOT be marked used after invalid proof");
    console.log("  PASS [5/10]: eligibility_gate rejected tampered proof (Error #8 InvalidProof), state untouched");
  }

  // --- TEST 6: EligibilityGate rejects unauthorized action context (#6) ---
  {
    const unauthorizedCtx = stringToField("unauthorized-action-context-v99").toString();
    const res = invokeSoroban({
      contractId: gateId,
      method: "verify_and_claim",
      args: [
        "--snapshot_id",
        String(snapshot.snapshotId),
        "--action_context",
        unauthorizedCtx,
        "--nullifier",
        aliceNullifier,
        "--proof",
        JSON.stringify(aliceSorobanProof),
      ],
      send: false,
    });
    assertContractError(res, 6, "unauthorized context");
    console.log("  PASS [6/10]: eligibility_gate rejected unauthorized action context (Error #6 UnauthorizedContext)");
  }

  // --- TEST 7: EligibilityGate rejects proof generated against attacker-forged Merkle root (#8) ---
  {
    const attackerSecret = stringToField("attacker-unlisted-secret");
    const attackerSalt = stringToField("attacker-salt");
    const attackerId = deriveIdentityCommitment(attackerSecret);
    const forgedAllowTree = new PoseidonMerkleTree(
      [hashAllowlistLeaf(attackerId, attackerSalt)],
      TREE_DEPTH
    );
    const forgedNftTree = new PoseidonMerkleTree(
      [hashNftLeaf(attackerId, snapshot.collectionId, 999n, snapshot.snapshotLedger)],
      TREE_DEPTH
    );
    const fa = forgedAllowTree.getProof(0);
    const fn = forgedNftTree.getProof(0);

    // Proof is mathematically valid for the attacker's FORGED roots,
    // but EligibilityGate feeds its own authenticated roots into the verifier!
    const forged = proveCustomInput(
      buildCircuitInput({
        allowlistRoot: forgedAllowTree.root,
        nftRoot: forgedNftTree.root,
        collectionId: snapshot.collectionId,
        snapshotLedger: snapshot.snapshotLedger,
        actionContext: snapshot.actionContext,
        identitySecret: attackerSecret,
        allowlistSalt: attackerSalt,
        tokenId: 999n,
        allowlistPathElements: fa.pathElements,
        allowlistPathIndices: fa.pathIndices,
        nftPathElements: fn.pathElements,
        nftPathIndices: fn.pathIndices,
      })
    );
    const res = invokeSoroban({
      contractId: gateId,
      method: "verify_and_claim",
      args: [
        "--snapshot_id",
        String(snapshot.snapshotId),
        "--action_context",
        snapshot.actionContext,
        "--nullifier",
        forged.publicSignals[0],
        "--proof",
        JSON.stringify(snarkjsProofToSorobanArg(forged.proof)),
      ],
      send: false,
    });
    assertContractError(res, 8, "forged root proof");
    console.log("  PASS [7/10]: eligibility_gate rejected proof built against forged Merkle roots (Error #8 InvalidProof)");
  }

  // --- TEST 8: EligibilityGate rejects proof built for a different NFT collection (#8) ---
  {
    const wrongCol = stringToField("some-other-nft-collection");
    const wrongColTree = new PoseidonMerkleTree(
      [hashNftLeaf(alice.identityCommitment, wrongCol, 101n, snapshot.snapshotLedger)],
      TREE_DEPTH
    );
    const wn = wrongColTree.getProof(0);
    const wrongColProof = proveCustomInput(
      buildCircuitInput({
        allowlistRoot: snapshot.allowlistRoot,
        nftRoot: wrongColTree.root,
        collectionId: wrongCol,
        snapshotLedger: snapshot.snapshotLedger,
        actionContext: snapshot.actionContext,
        identitySecret: alice.identitySecret,
        allowlistSalt: alice.allowlistSalt,
        tokenId: 101n,
        allowlistPathElements: aliceAllow.pathElements,
        allowlistPathIndices: aliceAllow.pathIndices,
        nftPathElements: wn.pathElements,
        nftPathIndices: wn.pathIndices,
      })
    );
    const res = invokeSoroban({
      contractId: gateId,
      method: "verify_and_claim",
      args: [
        "--snapshot_id",
        String(snapshot.snapshotId),
        "--action_context",
        snapshot.actionContext,
        "--nullifier",
        wrongColProof.publicSignals[0],
        "--proof",
        JSON.stringify(snarkjsProofToSorobanArg(wrongColProof.proof)),
      ],
      send: false,
    });
    assertContractError(res, 8, "wrong collection proof");
    console.log("  PASS [8/10]: eligibility_gate rejected proof for wrong NFT collection (Error #8 InvalidProof)");
  }

  // --- TEST 9: REAL ON-CHAIN STATE-CHANGING CLAIM FOR ALICE -> ACCEPTED, THEN REPLAY REJECTED (#7) ---
  {
    // Use a fresh context per test run OR check if Alice already claimed on this context;
    // enable a run-specific context when needed so repeated CI runs always test live claim + replay.
    const alreadyUsed = invokeSoroban({
      contractId: gateId,
      method: "is_nullifier_used",
      args: [
        "--action_context",
        snapshot.actionContext,
        "--nullifier",
        aliceNullifier,
      ],
      send: false,
    });

    let claimContext = snapshot.actionContext;
    let claimNullifier = aliceNullifier;
    let claimProofArg = aliceSorobanProof;

    if (alreadyUsed.ok && alreadyUsed.stdout === "true") {
      // Create a fresh enabled action context so re-running the test suite always exercises
      // a live state-changing acceptance AND an immediate replay rejection on testnet.
      const runCtxLabel = `caatinga:dual-eligibility:e2e:${Date.now()}`;
      claimContext = stringToField(runCtxLabel).toString();
      const enableRes = invokeSoroban({
        contractId: gateId,
        method: "set_context_enabled",
        args: ["--action_context", claimContext, "--enabled", "true"],
        send: true,
      });
      assert.equal(enableRes.ok, true, `Failed to enable fresh e2e context: ${enableRes.stderr}`);

      const fresh = proveCustomInput(
        buildCircuitInput({
          allowlistRoot: snapshot.allowlistRoot,
          nftRoot: snapshot.nftRoot,
          collectionId: snapshot.collectionId,
          snapshotLedger: snapshot.snapshotLedger,
          actionContext: claimContext,
          identitySecret: alice.identitySecret,
          allowlistSalt: alice.allowlistSalt,
          tokenId: aliceNft.tokenId,
          allowlistPathElements: aliceAllow.pathElements,
          allowlistPathIndices: aliceAllow.pathIndices,
          nftPathElements: aliceNft.pathElements,
          nftPathIndices: aliceNft.pathIndices,
        })
      );
      claimNullifier = fresh.publicSignals[0];
      claimProofArg = snarkjsProofToSorobanArg(fresh.proof);
    }

    // Live testnet transaction: VALID PROOF ACCEPTED ON-CHAIN
    const claimRes = invokeSoroban({
      contractId: gateId,
      method: "verify_and_claim",
      args: [
        "--snapshot_id",
        String(snapshot.snapshotId),
        "--action_context",
        claimContext,
        "--nullifier",
        claimNullifier,
        "--proof",
        JSON.stringify(claimProofArg),
      ],
      send: true,
    });
    assert.equal(claimRes.ok, true, `Live on-chain claim failed: ${claimRes.stderr}`);
    assert.equal(claimRes.stdout, "true");

    const usedAfter = invokeSoroban({
      contractId: gateId,
      method: "is_nullifier_used",
      args: ["--action_context", claimContext, "--nullifier", claimNullifier],
      send: false,
    });
    assert.equal(usedAfter.ok, true);
    assert.equal(usedAfter.stdout, "true");
    console.log("  PASS [9/10]: eligibility_gate accepted valid proof ON-CHAIN (live testnet tx) & marked nullifier used");

    // Immediate REPLAY of the exact same valid proof must fail with Error #7 (NullifierAlreadyUsed)
    const replayRes = invokeSoroban({
      contractId: gateId,
      method: "verify_and_claim",
      args: [
        "--snapshot_id",
        String(snapshot.snapshotId),
        "--action_context",
        claimContext,
        "--nullifier",
        claimNullifier,
        "--proof",
        JSON.stringify(claimProofArg),
      ],
      send: false,
    });
    assertContractError(replayRes, 7, "replay nullifier");
    console.log("  PASS [10/10]: eligibility_gate rejected replay of valid proof (Error #7 NullifierAlreadyUsed)");
  }

  console.log("\nAll 10/10 live Stellar testnet on-chain tests passed!");
}

main();

