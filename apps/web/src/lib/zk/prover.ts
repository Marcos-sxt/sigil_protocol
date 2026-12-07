import {
  concatG1Bytes,
  concatG2Bytes,
  serializeProof,
} from "@caatinga/zk/browser";
import type { CircuitWitnessInput } from "./crypto";

export interface SorobanProofHex {
  a: string;
  b: string;
  c: string;
}

export interface GeneratedProofBundle {
  proofJson: Record<string, unknown>;
  publicSignals: string[];
  sorobanProof: SorobanProofHex;
  nullifier: string;
  localVerified: boolean;
  elapsedMs: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function serializeProofToSorobanHex(
  proofJson: Record<string, unknown>
): SorobanProofHex {
  const serialized = serializeProof(
    proofJson as Parameters<typeof serializeProof>[0]
  );
  return {
    a: bytesToHex(concatG1Bytes(serialized.a)),
    b: bytesToHex(concatG2Bytes(serialized.b)),
    c: bytesToHex(concatG1Bytes(serialized.c)),
  };
}

/**
 * Swaps G1 points (a <-> c) so the proof remains syntactically valid BLS12-381
 * points while failing the on-chain Groth16 pairing check with Error #8.
 */
export function tamperProofSwapAC(proof: SorobanProofHex): SorobanProofHex {
  return {
    a: proof.c,
    b: proof.b,
    c: proof.a,
  };
}

let workerSeq = 0;

export function generateProofInWorker(
  input: CircuitWitnessInput
): Promise<GeneratedProofBundle> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("../../workers/prover.worker.ts", import.meta.url),
      { type: "module" }
    );
    const id = ++workerSeq;

    worker.onmessage = (event) => {
      const data = event.data;
      if (data.id !== id) return;
      worker.terminate();

      if (!data.ok) {
        reject(new Error(data.error || "Proof generation failed"));
        return;
      }

      try {
        const sorobanProof = serializeProofToSorobanHex(data.proof);
        resolve({
          proofJson: data.proof,
          publicSignals: data.publicSignals,
          sorobanProof,
          nullifier: String(data.publicSignals[0]),
          localVerified: Boolean(data.localVerified),
          elapsedMs: Number(data.elapsedMs || 0),
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || "Worker execution failed"));
    };

    worker.postMessage({
      id,
      input,
      wasmUrl: "/zk/main.wasm",
      zkeyUrl: "/zk/circuit_final.zkey",
      vkUrl: "/zk/verification_key.json",
    });
  });
}

