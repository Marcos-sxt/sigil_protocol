import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serializeProof } from "@caatinga/zk";
import { concatG1Bytes, concatG2Bytes } from "@caatinga/zk/browser";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, "../..");

export const NETWORK = process.env.CAATINGA_NETWORK || "testnet";
export const SOURCE = process.env.CAATINGA_SOURCE || "deployer";
export const RPC_URL =
  process.env.SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function loadArtifacts(network = NETWORK) {
  const file = path.join(PROJECT_ROOT, "caatinga.artifacts.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const net = data.networks?.[network];
  if (!net || !net.contracts) {
    throw new Error(`No deployed contracts found for network "${network}" in caatinga.artifacts.json`);
  }
  return net.contracts;
}

export function getContractId(contractName, network = NETWORK) {
  const contracts = loadArtifacts(network);
  const id = contracts[contractName]?.contractId;
  if (!id) {
    throw new Error(`Contract "${contractName}" is not deployed on "${network}"`);
  }
  return id;
}

export function getSourceAddress(source = SOURCE) {
  return execFileSync("stellar", ["keys", "address", source], {
    cwd: PROJECT_ROOT,
    encoding: "utf8",
  }).trim();
}

export async function getLatestLedger(rpcUrl = RPC_URL) {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
  });
  if (!res.ok) {
    throw new Error(`Soroban RPC getLatestLedger failed: HTTP ${res.status}`);
  }
  const body = await res.json();
  if (!body?.result?.sequence) {
    throw new Error(`Unexpected getLatestLedger response: ${JSON.stringify(body)}`);
  }
  return Number(body.result.sequence);
}

/**
 * Serializes a snarkjs BLS12-381 proof JSON into the Soroban `Proof` struct JSON
 * argument accepted by `stellar contract invoke` (matching `@caatinga/zk`).
 */
export function snarkjsProofToSorobanArg(proofJson) {
  const serialized = serializeProof(proofJson);
  return {
    a: bytesToHex(concatG1Bytes(serialized.a)),
    b: bytesToHex(concatG2Bytes(serialized.b)),
    c: bytesToHex(concatG1Bytes(serialized.c)),
  };
}

/**
 * Invokes a deployed Soroban contract via the official `stellar` CLI.
 * Uses `--send=no` for read-only / simulation calls, or `--send=yes` for
 * real state-changing testnet transactions.
 */
export function invokeSoroban({
  contractId,
  method,
  args = [],
  send = false,
  source = SOURCE,
  network = NETWORK,
}) {
  const cliArgs = [
    "contract",
    "invoke",
    "--id",
    contractId,
    "--source-account",
    source,
    "--network",
    network,
    "--send",
    send ? "yes" : "no",
    "--",
    method,
    ...args,
  ];

  try {
    const stdout = execFileSync("stellar", cliArgs, {
      cwd: PROJECT_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout: stdout.trim(), stderr: "" };
  } catch (err) {
    return {
      ok: false,
      stdout: (err.stdout || "").toString().trim(),
      stderr: (err.stderr || "").toString().trim(),
      status: err.status,
    };
  }
}

/**
 * Parses JSON output from `stellar contract invoke`.
 */
export function parseSorobanJson(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

