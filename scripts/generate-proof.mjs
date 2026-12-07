import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buildCircuitInput } from "./lib/crypto.mjs";
import { PROJECT_ROOT } from "./lib/stellar.mjs";

const participant = process.argv[2] || "alice";
const snapshotPath = path.join(PROJECT_ROOT, ".artifacts/demo/snapshot.json");
const secretsPath = path.join(PROJECT_ROOT, ".artifacts/demo/demo-secrets.json");

if (!fs.existsSync(snapshotPath) || !fs.existsSync(secretsPath)) {
  console.error("Missing .artifacts/demo/snapshot.json. Run `node scripts/setup-demo-state.mjs` first.");
  process.exit(1);
}

const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
const secrets = JSON.parse(fs.readFileSync(secretsPath, "utf8"));

const profile = secrets[participant];
const allowProof = snapshot.allowlistProofs[participant];
const nftProof = snapshot.nftProofs[participant];

if (!profile) {
  console.error(`Unknown participant "${participant}". Available: ${Object.keys(secrets).join(", ")}`);
  process.exit(1);
}
if (!allowProof || !nftProof) {
  console.error(
    `Participant "${participant}" is not dual-eligible (inAllowlist=${Boolean(allowProof)}, hasNft=${Boolean(nftProof)}).`
  );
  process.exit(1);
}

const input = buildCircuitInput({
  allowlistRoot: snapshot.allowlistRoot,
  nftRoot: snapshot.nftRoot,
  collectionId: snapshot.collectionId,
  snapshotLedger: snapshot.snapshotLedger,
  actionContext: snapshot.actionContext,
  identitySecret: profile.identitySecret,
  allowlistSalt: profile.allowlistSalt,
  tokenId: nftProof.tokenId,
  allowlistPathElements: allowProof.pathElements,
  allowlistPathIndices: allowProof.pathIndices,
  nftPathElements: nftProof.pathElements,
  nftPathIndices: nftProof.pathIndices,
});

const inputPath = path.join(PROJECT_ROOT, "circuits/input.json");
fs.writeFileSync(inputPath, JSON.stringify(input, null, 2));
console.log(`Wrote witness input for "${participant}" to circuits/input.json`);

execFileSync("npx", ["ctg", "zk", "prove", "main"], {
  cwd: PROJECT_ROOT,
  stdio: "inherit",
});

const publicSignals = JSON.parse(
  fs.readFileSync(path.join(PROJECT_ROOT, ".artifacts/zk/main/public.json"), "utf8")
);
console.log("\nPublic signals (.artifacts/zk/main/public.json):");
console.log("  [0] nullifier:     ", publicSignals[0]);
console.log("  [1] allowlistRoot: ", publicSignals[1]);
console.log("  [2] nftRoot:       ", publicSignals[2]);
console.log("  [3] collectionId:  ", publicSignals[3]);
console.log("  [4] snapshotLedger:", publicSignals[4]);
console.log("  [5] actionContext: ", publicSignals[5]);

