import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BLS12_381_FR_MODULUS,
  DEMO_PERSONAS,
  buildPersonaCircuitInput,
  deriveIdentityCommitment,
  deriveNullifier,
  stringToField,
} from "../crypto.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_PATH = path.resolve(__dirname, "../../../../public/demo/snapshot.json");

test("browser crypto helpers match CLI snapshot roots and domain tags", async () => {
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
  const canonicalCtx = await stringToField("caatinga:dual-eligibility:claim:v1");
  assert.equal(canonicalCtx.toString(), snapshot.actionContext);

  const alice = DEMO_PERSONAS.find((p) => p.id === "alice");
  assert.ok(alice);
  const built = await buildPersonaCircuitInput(alice, snapshot, canonicalCtx.toString());

  assert.equal(built.hasMissingBranch, false);
  assert.equal(built.input.tokenId, "101");
  assert.equal(built.input.allowlistRoot, snapshot.allowlistRoot);
  assert.equal(built.input.nftRoot, snapshot.nftRoot);

  const secret = await stringToField(alice.secretLabel);
  assert.ok(secret > 0n && secret < BLS12_381_FR_MODULUS);
  assert.equal(
    deriveIdentityCommitment(secret).toString(),
    built.identityCommitment
  );
  assert.equal(
    deriveNullifier(secret, canonicalCtx).toString(),
    built.expectedNullifier
  );
});

