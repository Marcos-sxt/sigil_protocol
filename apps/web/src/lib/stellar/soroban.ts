import {
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  getAddress,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import {
  CONTRACTS,
  GATE_ERROR_MAP,
  MASQUERADE_CHAMBERS,
  TESTNET_CONFIG,
} from "@/lib/config/contracts";
import { stringToField } from "@/lib/zk/crypto";
import type { SorobanProofHex } from "@/lib/zk/prover";

const GUEST_KEY_STORAGE = "masquerade:testnet-guest-secret:v1";

function getRpcServer(): rpc.Server {
  return new rpc.Server(TESTNET_CONFIG.rpcUrl);
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function proofToScVal(proof: SorobanProofHex): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("a"),
      val: xdr.ScVal.scvBytes(hexToBytes(proof.a) as unknown as Buffer),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("b"),
      val: xdr.ScVal.scvBytes(hexToBytes(proof.b) as unknown as Buffer),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("c"),
      val: xdr.ScVal.scvBytes(hexToBytes(proof.c) as unknown as Buffer),
    }),
  ]);
}

export interface ParsedGateError {
  code: number | null;
  name: string;
  headline: string;
  recovery: string;
  raw: string;
}

export interface OnChainAdmissionEvent {
  id: string;
  ledger: number;
  txHash: string;
  snapshotId: number;
  actionContext: string;
  chamberTitle: string;
  nullifier: string;
}

export interface RecentAdmissionsFeed {
  events: OnChainAdmissionEvent[];
  unavailableReason?: string;
}

export function parseContractError(raw: string): ParsedGateError {
  const normalized = raw.toLowerCase();
  if (
    normalized.includes("cancelled") ||
    normalized.includes("canceled") ||
    normalized.includes("declined") ||
    normalized.includes("user rejected")
  ) {
    return {
      code: null,
      name: "SubmissionCancelled",
      headline: "Submission cancelled.",
      recovery: "Signature was declined in the wallet. Retry when ready.",
      raw,
    };
  }
  const match = raw.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match) {
    const code = Number(match[1]);
    const mapped = GATE_ERROR_MAP[code];
    if (mapped) {
      return {
        code,
        name: mapped.name,
        headline: mapped.headline,
        recovery: mapped.recovery,
        raw,
      };
    }
    return {
      code,
      name: `ContractError#${code}`,
      headline: `Contract rejected the invocation with code #${code}.`,
      recovery: "Inspect the transaction simulation output for details.",
      raw,
    };
  }
  return {
    code: null,
    name: "RpcOrNetworkError",
    headline: "Network unavailable.",
    recovery: "Check Stellar Testnet connectivity and ensure your fee-paying account is funded.",
    raw,
  };
}

async function simulateReadOnly(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<unknown> {
  const server = getRpcServer();
  const sourceAccount = await server.getAccount(CONTRACTS.adminAddress);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_CONFIG.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error);
  }
  if (!sim.result) {
    return null;
  }
  return scValToNative(sim.result.retval);
}

export interface OnChainSnapshot {
  snapshot_id: number;
  allowlist_root: string;
  nft_root: string;
  collection_id: string;
  snapshot_ledger: string;
  active: boolean;
}

export interface ChamberStatus {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  actionContext: string;
  enabled: boolean;
  claimCount: number;
}

export interface GateOverview {
  latestLedger: number;
  latestSnapshotId: number;
  snapshot: OnChainSnapshot | null;
  nftName: string;
  nftSymbol: string;
  nftSupply: number;
  chambers: ChamberStatus[];
}

export async function fetchGateOverview(): Promise<GateOverview> {
  const server = getRpcServer();
  const [ledgerInfo, latestSnapRaw, nftNameRaw, nftSymbolRaw, nftSupplyRaw] =
    await Promise.all([
      server.getLatestLedger(),
      simulateReadOnly(CONTRACTS.eligibilityGate, "latest_snapshot_id"),
      simulateReadOnly(CONTRACTS.nftDemo, "name"),
      simulateReadOnly(CONTRACTS.nftDemo, "symbol"),
      simulateReadOnly(CONTRACTS.nftDemo, "total_supply"),
    ]);

  const latestSnapshotId = Number(latestSnapRaw || 0);
  let snapshot: OnChainSnapshot | null = null;
  if (latestSnapshotId > 0) {
    const rawSnap = (await simulateReadOnly(
      CONTRACTS.eligibilityGate,
      "get_snapshot",
      [nativeToScVal(latestSnapshotId, { type: "u32" })]
    )) as Record<string, unknown>;

    snapshot = {
      snapshot_id: Number(rawSnap.snapshot_id),
      allowlist_root: String(rawSnap.allowlist_root),
      nft_root: String(rawSnap.nft_root),
      collection_id: String(rawSnap.collection_id),
      snapshot_ledger: String(rawSnap.snapshot_ledger),
      active: Boolean(rawSnap.active),
    };
  }

  const chambers: ChamberStatus[] = await Promise.all(
    MASQUERADE_CHAMBERS.map(async (c) => {
      const ctx = (await stringToField(c.label)).toString();
      const [enabledRaw, countRaw] = await Promise.all([
        simulateReadOnly(CONTRACTS.eligibilityGate, "is_context_enabled", [
          nativeToScVal(BigInt(ctx), { type: "u256" }),
        ]),
        simulateReadOnly(CONTRACTS.eligibilityGate, "claim_count", [
          nativeToScVal(BigInt(ctx), { type: "u256" }),
        ]),
      ]);
      return {
        id: c.id,
        label: c.label,
        title: c.title,
        subtitle: c.subtitle,
        actionContext: ctx,
        enabled: Boolean(enabledRaw),
        claimCount: Number(countRaw || 0),
      };
    })
  );

  return {
    latestLedger: ledgerInfo.sequence,
    latestSnapshotId,
    snapshot,
    nftName: String(nftNameRaw || "Caatinga Founders Pass"),
    nftSymbol: String(nftSymbolRaw || "CFP"),
    nftSupply: Number(nftSupplyRaw || 0),
    chambers,
  };
}

export async function checkNullifierUsed(
  actionContext: string,
  nullifier: string
): Promise<boolean> {
  const res = await simulateReadOnly(
    CONTRACTS.eligibilityGate,
    "is_nullifier_used",
    [
      nativeToScVal(BigInt(actionContext), { type: "u256" }),
      nativeToScVal(BigInt(nullifier), { type: "u256" }),
    ]
  );
  return Boolean(res);
}

export async function checkNullifiersForChambers(
  items: { chamberId: string; actionContext: string; nullifier: string }[]
): Promise<Record<string, boolean>> {
  const entries = await Promise.all(
    items.map(async (item) => {
      const used = await checkNullifierUsed(item.actionContext, item.nullifier);
      return [item.chamberId, used] as const;
    })
  );
  return Object.fromEntries(entries);
}

export async function fetchRecentAdmissions(
  latestLedger?: number
): Promise<RecentAdmissionsFeed> {
  try {
    const server = getRpcServer();
    const headLedger =
      latestLedger && latestLedger > 0
        ? latestLedger
        : (await server.getLatestLedger()).sequence;

    const chamberLookup = new Map<string, string>();
    await Promise.all(
      MASQUERADE_CHAMBERS.map(async (chamber) => {
        const ctx = (await stringToField(chamber.label)).toString();
        chamberLookup.set(ctx, chamber.title);
      })
    );

    // Public Soroban testnet RPC retains roughly 7 days (~100k ledgers); start ~24k ledgers back.
    const startLedger = Math.max(1, headLedger - 24000);
    const response = await server.getEvents({
      startLedger,
      filters: [{ type: "contract", contractIds: [CONTRACTS.eligibilityGate] }],
      limit: 12,
    });

    const events: OnChainAdmissionEvent[] = [];
    for (const ev of response.events || []) {
      const topics = (ev.topic || []).map((t) => scValToNative(t));
      const eventName = String(topics[0] || "");
      if (eventName !== "eligibility_claimed" && eventName !== "EligibilityClaimed") {
        continue;
      }
      const snapshotId = Number(topics[1] ?? 0);
      const actionContext = String(topics[2] ?? "");
      const payload = scValToNative(ev.value);
      const nullifier =
        payload && typeof payload === "object" && "nullifier" in payload
          ? String((payload as Record<string, unknown>).nullifier ?? "")
          : String(payload ?? "");
      events.push({
        id: ev.id || `${ev.txHash}-${ev.ledger}`,
        ledger: Number(ev.ledger || 0),
        txHash: String(ev.txHash || ""),
        snapshotId,
        actionContext,
        chamberTitle: chamberLookup.get(actionContext) || "External context",
        nullifier,
      });
    }

    events.sort((a, b) => b.ledger - a.ledger);
    return { events };
  } catch (err) {
    return {
      events: [],
      unavailableReason:
        err instanceof Error
          ? err.message
          : "On-chain admission history unavailable from RPC.",
    };
  }
}

export type SignerKind = "freighter" | "ephemeral";

export interface WalletSession {
  kind: SignerKind;
  publicKey: string;
}

export function loadEphemeralGuestKeypair(): Keypair | null {
  if (typeof window === "undefined") return null;
  const secret = window.localStorage.getItem(GUEST_KEY_STORAGE);
  if (!secret) return null;
  try {
    return Keypair.fromSecret(secret);
  } catch {
    return null;
  }
}

export async function createAndFundEphemeralGuest(): Promise<WalletSession> {
  const kp = Keypair.random();
  const res = await fetch(
    `${TESTNET_CONFIG.friendbotUrl}?addr=${encodeURIComponent(kp.publicKey())}`
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Friendbot funding failed (${res.status}): ${text}`);
  }
  window.localStorage.setItem(GUEST_KEY_STORAGE, kp.secret());
  return {
    kind: "ephemeral",
    publicKey: kp.publicKey(),
  };
}

export function clearEphemeralGuest(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(GUEST_KEY_STORAGE);
  }
}

export async function connectFreighterWallet(): Promise<WalletSession> {
  const conn = await isConnected();
  if (conn.error || !conn.isConnected) {
    throw new Error(
      "Freighter browser extension not detected. You can use a Testnet Guest Pass instead."
    );
  }
  const access = await requestAccess();
  if (access.error || !access.address) {
    throw new Error(access.error?.message || "Freighter access was declined.");
  }
  const addr = access.address || (await getAddress()).address;
  return {
    kind: "freighter",
    publicKey: addr,
  };
}

export interface ClaimSubmissionResult {
  mode: "simulate" | "live";
  accepted: boolean;
  txHash?: string;
  ledger?: number;
  explorerUrl?: string;
  nullifierUsedAfter: boolean;
  cpuInsns?: string;
  error?: ParsedGateError;
}

export async function submitVerifyAndClaim(params: {
  snapshotId: number;
  actionContext: string;
  nullifier: string;
  proof: SorobanProofHex;
  mode: "simulate" | "live";
  session: WalletSession | null;
  onStageChange?: (stage: "submitting" | "confirming", txHash?: string) => void;
}): Promise<ClaimSubmissionResult> {
  params.onStageChange?.("submitting");
  const server = getRpcServer();
  const sourcePublicKey = params.session?.publicKey || CONTRACTS.adminAddress;
  const account = await server.getAccount(sourcePublicKey);
  const contract = new Contract(CONTRACTS.eligibilityGate);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_CONFIG.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "verify_and_claim",
        nativeToScVal(params.snapshotId, { type: "u32" }),
        nativeToScVal(BigInt(params.actionContext), { type: "u256" }),
        nativeToScVal(BigInt(params.nullifier), { type: "u256" }),
        proofToScVal(params.proof)
      )
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(tx);

  if (rpc.Api.isSimulationError(sim)) {
    const nullifierUsedAfter = await checkNullifierUsed(
      params.actionContext,
      params.nullifier
    ).catch(() => false);

    return {
      mode: params.mode,
      accepted: false,
      nullifierUsedAfter,
      error: parseContractError(sim.error),
    };
  }

  const cpuInsns =
    "transactionData" in sim && sim.transactionData
      ? String(sim.transactionData.build().resources.instructions)
      : undefined;

  if (params.mode === "simulate") {
    const retval = sim.result ? Boolean(scValToNative(sim.result.retval)) : false;
    const nullifierUsedAfter = await checkNullifierUsed(
      params.actionContext,
      params.nullifier
    ).catch(() => false);
    return {
      mode: "simulate",
      accepted: retval,
      nullifierUsedAfter,
      cpuInsns,
    };
  }

  if (!params.session) {
    throw new Error("Connect Freighter or create a Disposable Testnet Pass to submit live.");
  }

  const assembled = rpc.assembleTransaction(tx, sim).build();
  let signedTxXdr: string;

  if (params.session.kind === "ephemeral") {
    const kp = loadEphemeralGuestKeypair();
    if (!kp || kp.publicKey() !== params.session.publicKey) {
      throw new Error("Disposable testnet key is missing from local storage.");
    }
    assembled.sign(kp);
    signedTxXdr = assembled.toXDR();
  } else {
    const signed = await signTransaction(assembled.toXDR(), {
      networkPassphrase: TESTNET_CONFIG.networkPassphrase,
      address: params.session.publicKey,
    });
    if (signed.error || !signed.signedTxXdr) {
      throw new Error(signed.error?.message || "Transaction signing cancelled.");
    }
    signedTxXdr = signed.signedTxXdr;
  }

  const txToSend = TransactionBuilder.fromXDR(
    signedTxXdr,
    TESTNET_CONFIG.networkPassphrase
  );
  const sendRes = await server.sendTransaction(txToSend);

  if (sendRes.status === "ERROR") {
    const nullifierUsedAfter = await checkNullifierUsed(
      params.actionContext,
      params.nullifier
    ).catch(() => false);
    return {
      mode: "live",
      accepted: false,
      txHash: sendRes.hash,
      nullifierUsedAfter,
      error: parseContractError(
        sendRes.errorResult ? sendRes.errorResult.toXDR("base64") : "Transaction rejected"
      ),
    };
  }

  params.onStageChange?.("confirming", sendRes.hash);

  // Poll getTransaction until ledger confirmation
  let finalRes = await server.getTransaction(sendRes.hash);
  for (let i = 0; i < 20 && finalRes.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    finalRes = await server.getTransaction(sendRes.hash);
  }

  const nullifierUsedAfter = await checkNullifierUsed(
    params.actionContext,
    params.nullifier
  ).catch(() => false);

  if (finalRes.status === "SUCCESS") {
    return {
      mode: "live",
      accepted: true,
      txHash: sendRes.hash,
      ledger: finalRes.ledger,
      explorerUrl: `${TESTNET_CONFIG.explorerBase}/tx/${sendRes.hash}`,
      nullifierUsedAfter,
      cpuInsns,
    };
  }

  return {
    mode: "live",
    accepted: false,
    txHash: sendRes.hash,
    explorerUrl: `${TESTNET_CONFIG.explorerBase}/tx/${sendRes.hash}`,
    nullifierUsedAfter,
    error: parseContractError(`Transaction status: ${finalRes.status}`),
  };
}
