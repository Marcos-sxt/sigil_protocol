import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buildCircuitInput, stringToField } from "./lib/crypto.mjs";
import {
  PROJECT_ROOT,
  NETWORK,
  SOURCE,
  getContractId,
  invokeSoroban,
  snarkjsProofToSorobanArg,
} from "./lib/stellar.mjs";

const ARTIFACTS_DIR = path.join(PROJECT_ROOT, ".artifacts/zk/main");

function banner(title) {
  console.log(`\n${"=".repeat(68)}\n${title}\n${"=".repeat(68)}`);
}

function main() {
  const snapshotPath = path.join(PROJECT_ROOT, ".artifacts/demo/snapshot.json");
  const secretsPath = path.join(PROJECT_ROOT, ".artifacts/demo/demo-secrets.json");
  if (!fs.existsSync(snapshotPath) || !fs.existsSync(secretsPath)) {
    throw new Error("Run `npm run setup:demo` first to mint demo NFTs and publish a snapshot.");
  }

  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  const secrets = JSON.parse(fs.readFileSync(secretsPath, "utf8"));

  const verifierId = getContractId("verifier");
  const nftId = getContractId("nft_demo");
  const gateId = getContractId("eligibility_gate");

  banner("ZK Dual Eligibility — Live Stellar Testnet Demo");
  console.log(`Network:          ${NETWORK}`);
  console.log(`Groth16Verifier:  ${verifierId} (BLS12-381 embedded VK)`);
  console.log(`NftDemoContract:  ${nftId}`);
  console.log(`EligibilityGate:  ${gateId}`);
  console.log(`Snapshot #${snapshot.snapshotId} @ ledger ${snapshot.snapshotLedger}`);
  console.log(`  allowlistRoot:  ${snapshot.allowlistRoot}`);
  console.log(`  nftRoot:        ${snapshot.nftRoot}`);
  console.log(`  collectionId:   ${snapshot.collectionId}`);
  console.log(`  actionContext:  ${snapshot.actionContext}`);

  // 1. Generate valid Groth16 proof for Bob using Caatinga CLI
  banner("1. Generate Valid BLS12-381 Groth16 Proof (Bob: Allowlist AND NFT #102)");
  const bob = secrets.bob;
  const bobAllow = snapshot.allowlistProofs.bob;
  const bobNft = snapshot.nftProofs.bob;

  // Enable a fresh demo context so repeated demo runs can show live acceptance + replay
  const demoContextLabel = `caatinga:dual-eligibility:demo:${Date.now()}`;
  const demoContext = stringToField(demoContextLabel).toString();
  const enableRes = invokeSoroban({
    contractId: gateId,
    method: "set_context_enabled",
    args: ["--action_context", demoContext, "--enabled", "true"],
    send: true,
  });
  if (!enableRes.ok) {
    throw new Error(`Failed to enable demo context: ${enableRes.stderr}`);
  }
  console.log(`Enabled demo action context: ${demoContextLabel}`);

  const bobInput = buildCircuitInput({
    allowlistRoot: snapshot.allowlistRoot,
    nftRoot: snapshot.nftRoot,
    collectionId: snapshot.collectionId,
    snapshotLedger: snapshot.snapshotLedger,
    actionContext: demoContext,
    identitySecret: bob.identitySecret,
    allowlistSalt: bob.allowlistSalt,
    tokenId: bobNft.tokenId,
    allowlistPathElements: bobAllow.pathElements,
    allowlistPathIndices: bobAllow.pathIndices,
    nftPathElements: bobNft.pathElements,
    nftPathIndices: bobNft.pathIndices,
  });
  fs.writeFileSync(
    path.join(PROJECT_ROOT, "circuits/input.json"),
    JSON.stringify(bobInput, null, 2)
  );
  execFileSync("npx", ["ctg", "zk", "prove", "main"], {
    cwd: PROJECT_ROOT,
    stdio: "inherit",
  });

  const proofJson = JSON.parse(
    fs.readFileSync(path.join(ARTIFACTS_DIR, "proof.json"), "utf8")
  );
  const publicSignals = JSON.parse(
    fs.readFileSync(path.join(ARTIFACTS_DIR, "public.json"), "utf8")
  );
  const sorobanProof = snarkjsProofToSorobanArg(proofJson);
  const nullifier = publicSignals[0];

  console.log(`\nNullifier (public): ${nullifier}`);
  console.log("Private witness (NEVER sent on-chain): identitySecret, allowlistSalt, tokenId=102, Merkle paths");

  // 2. Direct Caatinga verifier invocation (`ctg zk invoke --embed-vk`)
  banner("2. Verify Directly via Caatinga CLI (`ctg zk invoke main --embed-vk`)");
  execFileSync(
    "npx",
    ["ctg", "zk", "invoke", "main", "--embed-vk", "--network", NETWORK, "--source", SOURCE],
    { cwd: PROJECT_ROOT, stdio: "inherit" }
  );

  // 3. Submit tampered proof on-chain -> REJECTED
  banner("3. Submit Tampered Proof to EligibilityGate -> REJECTED ON-CHAIN");
  const tamperedProof = { a: sorobanProof.c, b: sorobanProof.b, c: sorobanProof.a };
  const badRes = invokeSoroban({
    contractId: gateId,
    method: "verify_and_claim",
    args: [
      "--snapshot_id",
      String(snapshot.snapshotId),
      "--action_context",
      demoContext,
      "--nullifier",
      nullifier,
      "--proof",
      JSON.stringify(tamperedProof),
    ],
    send: false,
  });
  console.log("Result:", badRes.ok ? `UNEXPECTED OK (${badRes.stdout})` : "REJECTED ON-CHAIN");
  if (!badRes.ok) {
    const errLine = (badRes.stderr || "").split("\n").find((l) => l.includes("Error(Contract")) || badRes.stderr;
    console.log("On-chain error:", errLine.trim());
  }

  // 4. Submit valid proof on-chain -> ACCEPTED
  banner("4. Submit Valid Proof to EligibilityGate -> ACCEPTED ON-CHAIN");
  const okRes = invokeSoroban({
    contractId: gateId,
    method: "verify_and_claim",
    args: [
      "--snapshot_id",
      String(snapshot.snapshotId),
      "--action_context",
      demoContext,
      "--nullifier",
      nullifier,
      "--proof",
      JSON.stringify(sorobanProof),
    ],
    send: true,
  });
  if (!okRes.ok) {
    throw new Error(`Valid proof claim failed: ${okRes.stderr}`);
  }
  console.log("On-chain return value:", okRes.stdout);

  // 5. Replay exact same valid proof -> REJECTED (NullifierAlreadyUsed)
  banner("5. Replay Same Valid Proof -> REJECTED ON-CHAIN (NullifierAlreadyUsed)");
  const replayRes = invokeSoroban({
    contractId: gateId,
    method: "verify_and_claim",
    args: [
      "--snapshot_id",
      String(snapshot.snapshotId),
      "--action_context",
      demoContext,
      "--nullifier",
      nullifier,
      "--proof",
      JSON.stringify(sorobanProof),
    ],
    send: false,
  });
  console.log("Result:", replayRes.ok ? `UNEXPECTED OK (${replayRes.stdout})` : "REJECTED ON-CHAIN (Replay Blocked)");
  if (!replayRes.ok) {
    const errLine = (replayRes.stderr || "").split("\n").find((l) => l.includes("Error(Contract")) || replayRes.stderr;
    console.log("On-chain error:", errLine.trim());
  }
}

main();

