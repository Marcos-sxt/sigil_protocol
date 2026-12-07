/// <reference lib="webworker" />
import * as snarkjs from "snarkjs";

interface ProveRequest {
  id: number;
  input: Record<string, unknown>;
  wasmUrl: string;
  zkeyUrl: string;
  vkUrl: string;
}

self.onmessage = async (event: MessageEvent<ProveRequest>) => {
  const { id, input, wasmUrl, zkeyUrl, vkUrl } = event.data;
  const startedAt = performance.now();

  try {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      input,
      wasmUrl,
      zkeyUrl
    );

    const vkRes = await fetch(vkUrl);
    if (!vkRes.ok) {
      throw new Error(`Failed to load verification key (${vkRes.status})`);
    }
    const vk = await vkRes.json();
    const localVerified = await snarkjs.groth16.verify(vk, publicSignals, proof);

    self.postMessage({
      id,
      ok: true,
      proof,
      publicSignals,
      localVerified,
      elapsedMs: Math.round(performance.now() - startedAt),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      id,
      ok: false,
      error: message,
      elapsedMs: Math.round(performance.now() - startedAt),
    });
  }
};

