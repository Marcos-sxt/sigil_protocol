import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  TREE_DEPTH,
  deriveIdentityCommitment,
  hashAllowlistLeaf,
  hashNftLeaf,
  deriveNullifier,
  PoseidonMerkleTree,
  stringToField,
} from "./lib/crypto.mjs";
import {
  PROJECT_ROOT,
  SOURCE,
  NETWORK,
  getContractId,
  getLatestLedger,
  getSourceAddress,
  invokeSoroban,
  parseSorobanJson,
} from "./lib/stellar.mjs";

const DEMO_DIR = path.join(PROJECT_ROOT, ".artifacts/demo");
const ACTION_CONTEXT_LABEL = "caatinga:dual-eligibility:claim:v1";

/**
 * Deterministic DEMO-ONLY testnet participant secrets.
 * Never use deterministic secrets in production. Written only to gitignored
 * `.artifacts/demo/demo-secrets.json`.
 */
function buildDemoParticipants(deployerAddress) {
  // Derive deterministic valid G-addresses for Carol and Bob via stellar-sdk
  // or reuse deterministic Stellar Ed25519 public addresses.
  const ensureIdentity = (alias) => {
    try {
      return execFileSync("stellar", ["keys", "address", alias], {
        cwd: PROJECT_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch {
      execFileSync("stellar", ["keys", "generate", alias, "--network", NETWORK], {
        cwd: PROJECT_ROOT,
        stdio: ["ignore", "pipe", "pipe"],
      });
      return execFileSync("stellar", ["keys", "address", alias], {
        cwd: PROJECT_ROOT,
        encoding: "utf8",
      }).trim();
    }
  };

  const aliceAddress = deployerAddress;
  const bobAddress = ensureIdentity("zk_demo_bob");
  const carolAddress = ensureIdentity("zk_demo_carol");
  const daveAddress = ensureIdentity("zk_demo_dave");

  return [
    {
      name: "alice",
      walletAddress: aliceAddress,
      identitySecret: stringToField("demo-only-secret:alice:v1").toString(),
      allowlistSalt: stringToField("demo-only-salt:alice:v1").toString(),
      inAllowlist: true,
      mintTokenId: 101,
    },
    {
      name: "bob",
      walletAddress: bobAddress,
      identitySecret: stringToField("demo-only-secret:bob:v1").toString(),
      allowlistSalt: stringToField("demo-only-salt:bob:v1").toString(),
      inAllowlist: true,
      mintTokenId: 102,
    },
    {
      name: "carol",
      walletAddress: carolAddress,
      identitySecret: stringToField("demo-only-secret:carol:v1").toString(),
      allowlistSalt: stringToField("demo-only-salt:carol:v1").toString(),
      inAllowlist: false, // Owns NFT #103, NOT in allowlist
      mintTokenId: 103,
    },
    {
      name: "dave",
      walletAddress: daveAddress,
      identitySecret: stringToField("demo-only-secret:dave:v1").toString(),
      allowlistSalt: stringToField("demo-only-salt:dave:v1").toString(),
      inAllowlist: true, // In allowlist, owns NO NFT
      mintTokenId: null,
    },
  ];
}

async function main() {
  fs.mkdirSync(DEMO_DIR, { recursive: true });

  const nftContractId = getContractId("nft_demo");
  const gateContractId = getContractId("eligibility_gate");
  const verifierContractId = getContractId("verifier");
  const deployerAddress = getSourceAddress(SOURCE);

  console.log("Contracts on", NETWORK);
  console.log("  verifier:        ", verifierContractId);
  console.log("  nft_demo:        ", nftContractId);
  console.log("  eligibility_gate:", gateContractId);

  const participants = buildDemoParticipants(deployerAddress);

  // 1. Mint demo NFTs on-chain if not already minted
  console.log("\n[1/4] Ensuring demo NFTs are minted on nft_demo...");
  for (const p of participants) {
    if (p.mintTokenId == null) continue;
    const check = invokeSoroban({
      contractId: nftContractId,
      method: "owner_of",
      args: ["--token_id", String(p.mintTokenId)],
      send: false,
    });
    if (check.ok) {
      console.log(`  Token #${p.mintTokenId} already minted -> owner ${parseSorobanJson(check.stdout)}`);
      continue;
    }
    const mintRes = invokeSoroban({
      contractId: nftContractId,
      method: "mint",
      args: ["--to", p.walletAddress, "--token_id", String(p.mintTokenId)],
      send: true,
    });
    if (!mintRes.ok) {
      throw new Error(`Failed to mint token #${p.mintTokenId}: ${mintRes.stderr}`);
    }
    console.log(`  Minted token #${p.mintTokenId} -> ${p.name} (${p.walletAddress})`);
  }

  // 2. Read live on-chain NFT state from Soroban at a pinned snapshot ledger
  console.log("\n[2/4] Reading live on-chain NFT ownership from Soroban RPC...");
  const snapshotLedger = await getLatestLedger();
  const idsRes = invokeSoroban({
    contractId: nftContractId,
    method: "token_ids",
    send: false,
  });
  if (!idsRes.ok) {
    throw new Error(`Failed to read token_ids: ${idsRes.stderr}`);
  }
  const tokenIds = parseSorobanJson(idsRes.stdout);
  const onChainOwnership = [];
  for (const tokenId of tokenIds) {
    const ownerRes = invokeSoroban({
      contractId: nftContractId,
      method: "owner_of",
      args: ["--token_id", String(tokenId)],
      send: false,
    });
    if (!ownerRes.ok) {
      throw new Error(`Failed to read owner_of(${tokenId}): ${ownerRes.stderr}`);
    }
    const owner = parseSorobanJson(ownerRes.stdout);
    onChainOwnership.push({ tokenId: Number(tokenId), owner });
  }
  console.log(`  Snapshot ledger: ${snapshotLedger}`);
  console.log(`  Observed tokens: ${JSON.stringify(onChainOwnership)}`);

  // 3. Build authenticated Poseidon-BLS12-381 Merkle trees
  console.log("\n[3/4] Building domain-separated Poseidon-BLS12-381 Merkle trees...");
  const collectionId = stringToField(nftContractId);
  const actionContext = stringToField(ACTION_CONTEXT_LABEL);

  const walletToIdentity = new Map();
  for (const p of participants) {
    p.identityCommitment = deriveIdentityCommitment(p.identitySecret).toString();
    walletToIdentity.set(p.walletAddress, p);
  }

  // Allowlist leaves
  const allowlistEntries = participants
    .filter((p) => p.inAllowlist)
    .map((p, index) => ({
      index,
      name: p.name,
      identityCommitment: p.identityCommitment,
      allowlistSalt: p.allowlistSalt,
      leaf: hashAllowlistLeaf(p.identityCommitment, p.allowlistSalt).toString(),
    }));
  const allowlistTree = new PoseidonMerkleTree(
    allowlistEntries.map((e) => e.leaf),
    TREE_DEPTH
  );

  // NFT ownership snapshot leaves (strictly derived from on-chain owner_of state)
  const nftEntries = [];
  for (const item of onChainOwnership) {
    const ownerProfile = walletToIdentity.get(item.owner);
    if (!ownerProfile) continue;
    const leaf = hashNftLeaf(
      ownerProfile.identityCommitment,
      collectionId,
      BigInt(item.tokenId),
      BigInt(snapshotLedger)
    ).toString();
    nftEntries.push({
      index: nftEntries.length,
      name: ownerProfile.name,
      tokenId: item.tokenId,
      identityCommitment: ownerProfile.identityCommitment,
      leaf,
    });
  }
  const nftTree = new PoseidonMerkleTree(
    nftEntries.map((e) => e.leaf),
    TREE_DEPTH
  );

  // Determine next snapshot ID on eligibility_gate
  const latestIdRes = invokeSoroban({
    contractId: gateContractId,
    method: "latest_snapshot_id",
    send: false,
  });
  const latestId = latestIdRes.ok ? Number(parseSorobanJson(latestIdRes.stdout) || 0) : 0;
  const snapshotId = latestId + 1;

  // 4. Publish authenticated snapshot & enable action context on-chain
  console.log(`\n[4/4] Publishing snapshot #${snapshotId} and enabling context on eligibility_gate...`);
  const pubRes = invokeSoroban({
    contractId: gateContractId,
    method: "publish_snapshot",
    args: [
      "--snapshot_id",
      String(snapshotId),
      "--allowlist_root",
      allowlistTree.root.toString(),
      "--nft_root",
      nftTree.root.toString(),
      "--collection_id",
      collectionId.toString(),
      "--snapshot_ledger",
      String(snapshotLedger),
    ],
    send: true,
  });
  if (!pubRes.ok) {
    throw new Error(`publish_snapshot failed: ${pubRes.stderr}`);
  }

  const ctxRes = invokeSoroban({
    contractId: gateContractId,
    method: "set_context_enabled",
    args: ["--action_context", actionContext.toString(), "--enabled", "true"],
    send: true,
  });
  if (!ctxRes.ok) {
    throw new Error(`set_context_enabled failed: ${ctxRes.stderr}`);
  }

  // Write public snapshot manifest (no secrets)
  const publicSnapshot = {
    network: NETWORK,
    snapshotId,
    snapshotLedger,
    contracts: {
      verifier: verifierContractId,
      nft_demo: nftContractId,
      eligibility_gate: gateContractId,
    },
    collectionId: collectionId.toString(),
    actionContextLabel: ACTION_CONTEXT_LABEL,
    actionContext: actionContext.toString(),
    treeDepth: TREE_DEPTH,
    allowlistRoot: allowlistTree.root.toString(),
    nftRoot: nftTree.root.toString(),
    allowlistProofs: Object.fromEntries(
      allowlistEntries.map((e) => {
        const proof = allowlistTree.getProof(e.index);
        return [
          e.name,
          {
            index: e.index,
            leaf: e.leaf,
            pathElements: proof.pathElements.map((x) => x.toString()),
            pathIndices: proof.pathIndices,
          },
        ];
      })
    ),
    nftProofs: Object.fromEntries(
      nftEntries.map((e) => {
        const proof = nftTree.getProof(e.index);
        return [
          e.name,
          {
            index: e.index,
            tokenId: e.tokenId,
            leaf: e.leaf,
            pathElements: proof.pathElements.map((x) => x.toString()),
            pathIndices: proof.pathIndices,
          },
        ];
      })
    ),
  };

  // Write private demo secrets separately (gitignored)
  const privateSecrets = Object.fromEntries(
    participants.map((p) => [
      p.name,
      {
        walletAddress: p.walletAddress,
        identitySecret: p.identitySecret,
        identityCommitment: p.identityCommitment,
        allowlistSalt: p.allowlistSalt,
        inAllowlist: p.inAllowlist,
        mintTokenId: p.mintTokenId,
        expectedNullifier: deriveNullifier(p.identitySecret, actionContext).toString(),
      },
    ])
  );

  fs.writeFileSync(
    path.join(DEMO_DIR, "snapshot.json"),
    JSON.stringify(publicSnapshot, null, 2)
  );
  fs.writeFileSync(
    path.join(DEMO_DIR, "demo-secrets.json"),
    JSON.stringify(privateSecrets, null, 2)
  );

  console.log("\nSnapshot published and saved:");
  console.log("  snapshotId:   ", snapshotId);
  console.log("  allowlistRoot:", publicSnapshot.allowlistRoot);
  console.log("  nftRoot:      ", publicSnapshot.nftRoot);
  console.log("  collectionId: ", publicSnapshot.collectionId);
  console.log("  actionContext:", publicSnapshot.actionContext);
  console.log("  Files written to .artifacts/demo/snapshot.json and .artifacts/demo/demo-secrets.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

