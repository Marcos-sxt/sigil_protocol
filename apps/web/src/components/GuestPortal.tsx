"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import {
  CONTRACTS,
  MASQUERADE_CHAMBERS,
  TESTNET_CONFIG,
} from "@/lib/config/contracts";
import {
  DEMO_PERSONAS,
  buildPersonaCircuitInput,
  stringToField,
  type DemoPersona,
  type PublicSnapshot,
} from "@/lib/zk/crypto";
import {
  generateProofInWorker,
  tamperProofSwapAC,
  type GeneratedProofBundle,
} from "@/lib/zk/prover";
import {
  canUnlockAdmissionDoors,
  chamberAvailabilityLabel,
  classifyWitnessFailure,
  deriveChamberAvailability,
  formatVerdictOutcome,
  type FlowStage,
} from "@/lib/zk/admissionViewModel";
import {
  clearLocalPasskey,
  createLocalPasskey,
  isWebAuthnSupported,
  loadLocalPasskey,
  type LocalPasskeyRecord,
} from "@/lib/zk/passkey";
import {
  checkNullifiersForChambers,
  clearEphemeralGuest,
  connectFreighterWallet,
  createAndFundEphemeralGuest,
  loadEphemeralGuestKeypair,
  parseContractError,
  submitVerifyAndClaim,
  type ChamberStatus,
  type ClaimSubmissionResult,
  type WalletSession,
} from "@/lib/stellar/soroban";
import type { AdmissionLogEntry } from "./AdmissionDesk";
import type { ConfirmedAdmissionRecord } from "./AdmissionDoorsCeremony";
import { MaskEmblem } from "./MaskEmblem";

interface GuestPortalProps {
  snapshot: PublicSnapshot | null;
  chambers: ChamberStatus[];
  rpcLoading: boolean;
  selectedChamberId: string;
  onSelectChamber: (chamberId: string) => void;
  onRecordAdmission: (entry: AdmissionLogEntry) => void;
  onConfirmedAdmission: (record: ConfirmedAdmissionRecord) => void;
  onInspectGatekeeper: () => void;
}

const PERSONA_ROMAN: Record<DemoPersona["id"], string> = {
  alice: "I",
  bob: "II",
  carol: "III",
  dave: "IV",
  impostor: "V",
};

const PERSONA_CREDENTIALS: Record<DemoPersona["id"], string> = {
  alice: "Listed · Platinum #101",
  bob: "Listed · Platinum #102",
  carol: "Not listed · Platinum #103",
  dave: "Listed · No Platinum NFT",
  impostor: "Mismatched credentials",
};

export function GuestPortal({
  snapshot,
  chambers,
  rpcLoading,
  selectedChamberId,
  onSelectChamber,
  onRecordAdmission,
  onConfirmedAdmission,
  onInspectGatekeeper,
}: GuestPortalProps) {
  const [selectedPersonaId, setSelectedPersonaId] =
    useState<DemoPersona["id"]>("alice");
  const [resolvedCtx, setResolvedCtx] = useState<string>("");
  const [nullifierPreview, setNullifierPreview] = useState<string>("");
  const [chamberUsedMap, setChamberUsedMap] = useState<Record<string, boolean>>(
    {}
  );
  const [nullifiersLoaded, setNullifiersLoaded] = useState<boolean>(false);
  const hasManualChamberRef = useRef<boolean>(false);

  const [stage, setStage] = useState<FlowStage>("idle");
  const [stageNotice, setStageNotice] = useState<{
    headline: string;
    detail: string;
    tone: "warning" | "danger";
  } | null>(null);
  const [proofBundle, setProofBundle] = useState<GeneratedProofBundle | null>(
    null
  );
  const [tamperEnabled, setTamperEnabled] = useState<boolean>(false);
  const [verdict, setVerdict] = useState<ClaimSubmissionResult | null>(null);

  const [walletSession, setWalletSession] = useState<WalletSession | null>(
    null
  );
  const [walletBusyKind, setWalletBusyKind] = useState<
    "ephemeral" | "freighter" | null
  >(null);
  const walletBusy = walletBusyKind !== null;
  const [walletError, setWalletError] = useState<string | null>(null);

  const [passkey, setPasskey] = useState<LocalPasskeyRecord | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState<boolean>(false);
  const [passkeyNotice, setPasskeyNotice] = useState<string | null>(null);
  const [passkeySupported, setPasskeySupported] = useState<boolean>(false);

  const persona =
    DEMO_PERSONAS.find((p) => p.id === selectedPersonaId) || DEMO_PERSONAS[0];
  const chamberMeta =
    MASQUERADE_CHAMBERS.find((c) => c.id === selectedChamberId) ||
    MASQUERADE_CHAMBERS[0];
  const liveChamber = chambers.find((c) => c.id === selectedChamberId);

  const isWorking =
    stage === "preparing" ||
    stage === "proving" ||
    stage === "funding" ||
    stage === "submitting" ||
    stage === "confirming";

  useEffect(() => {
    const existing = loadEphemeralGuestKeypair();
    if (existing) {
      setWalletSession({ kind: "ephemeral", publicKey: existing.publicKey() });
    }
    setPasskeySupported(isWebAuthnSupported());
    setPasskey(loadLocalPasskey());
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function syncContextAndNullifiers() {
      if (!snapshot) return;
      const ctx = (await stringToField(chamberMeta.label)).toString();
      const built = await buildPersonaCircuitInput(persona, snapshot, ctx);
      if (cancelled) return;

      setResolvedCtx(ctx);
      setNullifierPreview(built.expectedNullifier);
      setProofBundle(null);
      setVerdict(null);
      setStageNotice(null);
      setStage("idle");
      setNullifiersLoaded(false);

      try {
        const pairs = await Promise.all(
          MASQUERADE_CHAMBERS.map(async (c) => {
            const cCtx = (await stringToField(c.label)).toString();
            const cInput = await buildPersonaCircuitInput(persona, snapshot, cCtx);
            return {
              chamberId: c.id,
              actionContext: cCtx,
              nullifier: cInput.expectedNullifier,
            };
          })
        );
        const usedMap = await checkNullifiersForChambers(pairs);
        if (!cancelled) {
          setChamberUsedMap(usedMap);
          setNullifiersLoaded(true);
        }
      } catch {
        if (!cancelled) {
          setChamberUsedMap({});
          setNullifiersLoaded(true);
        }
      }
    }
    syncContextAndNullifiers();
    return () => {
      cancelled = true;
    };
  }, [persona, chamberMeta.label, snapshot]);

  // Auto-select the first available chamber on initial load if the default is already redeemed.
  useEffect(() => {
    if (
      hasManualChamberRef.current ||
      rpcLoading ||
      !nullifiersLoaded ||
      chambers.length === 0
    ) {
      return;
    }
    const currentStatus = deriveChamberAvailability({
      rpcLoading,
      liveChamber,
      nullifierUsed: chamberUsedMap[selectedChamberId] ?? null,
    });
    if (currentStatus === "available") {
      return;
    }
    const firstAvailable = MASQUERADE_CHAMBERS.find((c) => {
      const status = deriveChamberAvailability({
        rpcLoading,
        liveChamber: chambers.find((x) => x.id === c.id),
        nullifierUsed: chamberUsedMap[c.id] ?? null,
      });
      return status === "available";
    });
    if (firstAvailable && firstAvailable.id !== selectedChamberId) {
      onSelectChamber(firstAvailable.id);
    }
  }, [
    rpcLoading,
    nullifiersLoaded,
    chambers,
    chamberUsedMap,
    liveChamber,
    selectedChamberId,
    onSelectChamber,
  ]);

  async function runAdmissionFlow(mode: "simulate" | "live") {
    if (!snapshot || isWorking || walletBusy) return;

    setStage("preparing");
    setStageNotice(null);
    setWalletError(null);
    setVerdict(null);
    setProofBundle(null);

    let bundle: GeneratedProofBundle;
    let ctx = resolvedCtx;
    try {
      ctx = (await stringToField(chamberMeta.label)).toString();
      const built = await buildPersonaCircuitInput(persona, snapshot, ctx);
      setResolvedCtx(ctx);
      setNullifierPreview(built.expectedNullifier);

      setStage("proving");
      bundle = await generateProofInWorker(built.input);
      setProofBundle(bundle);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const failure = classifyWitnessFailure(persona, raw);
      setStageNotice({
        headline: failure.headline,
        detail: failure.detail,
        tone: "danger",
      });
      setStage("witness-rejected");
      return;
    }

    let activeSession = walletSession;
    if (mode === "live" && !activeSession) {
      try {
        setStage("funding");
        activeSession = await createAndFundEphemeralGuest();
        setWalletSession(activeSession);
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        setStageNotice({
          headline: "Could not create testnet account.",
          detail: `${raw}. Retry, connect Freighter, or run Simulate only (RPC).`,
          tone: "danger",
        });
        setStage("idle");
        return;
      }
    }

    try {
      setStage("submitting");
      const proofToSend = tamperEnabled
        ? tamperProofSwapAC(bundle.sorobanProof)
        : bundle.sorobanProof;

      const result = await submitVerifyAndClaim({
        snapshotId: snapshot.snapshotId,
        actionContext: ctx,
        nullifier: bundle.nullifier,
        proof: proofToSend,
        mode,
        session: activeSession,
        onStageChange: (txStage) => {
          setStage(txStage);
        },
      });

      setVerdict(result);
      setChamberUsedMap((prev) => ({
        ...prev,
        [chamberMeta.id]: result.nullifierUsedAfter,
      }));
      setStage("verdict");

      onRecordAdmission({
        id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
        chamberTitle: chamberMeta.title,
        actionContext: ctx,
        nullifier: bundle.nullifier,
        tampered: tamperEnabled,
        result,
      });

      if (canUnlockAdmissionDoors(result) && result.txHash) {
        onConfirmedAdmission({
          chamberTitle: chamberMeta.title,
          txHash: result.txHash,
          ledger: result.ledger,
        });
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const parsed = parseContractError(raw);
      setStageNotice({
        headline: parsed.headline,
        detail: parsed.recovery,
        tone: parsed.name === "SubmissionCancelled" ? "warning" : "danger",
      });
      setStage("idle");
    }
  }

  async function handleConnectFreighter() {
    setWalletBusyKind("freighter");
    setWalletError(null);
    setStageNotice(null);
    try {
      const session = await connectFreighterWallet();
      setWalletSession(session);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    } finally {
      setWalletBusyKind(null);
    }
  }

  function handleClearWallet() {
    if (walletSession?.kind === "ephemeral") {
      clearEphemeralGuest();
    }
    setWalletSession(null);
    setWalletError(null);
  }

  async function handleBindPasskey() {
    setPasskeyBusy(true);
    setPasskeyNotice(null);
    try {
      const created = await createLocalPasskey(activeMaskName);
      setPasskey(created);
    } catch (err) {
      setPasskeyNotice(
        err instanceof Error ? err.message : "Could not bind Passkey."
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  function handleClearPasskey() {
    clearLocalPasskey();
    setPasskey(null);
    setPasskeyNotice(null);
  }

  const activeMaskName = persona.displayName.replace(/^Guest [IV]+ — /, "");

  const verdictOutcome = verdict ? formatVerdictOutcome(verdict) : null;
  const activeAvailability = deriveChamberAvailability({
    rpcLoading,
    liveChamber,
    nullifierUsed: chamberUsedMap[chamberMeta.id] ?? null,
    checkingNullifiers: !nullifiersLoaded,
  });

  const stageHeadline = (() => {
    switch (stage) {
      case "idle":
        return stageNotice ? stageNotice.headline : "Present your invitation.";
      case "preparing":
        return "Preparing credentials...";
      case "proving":
        return "Generating proof...";
      case "funding":
        return "Creating testnet pass...";
      case "submitting":
        return "Verifying admission...";
      case "confirming":
        return "Awaiting confirmation...";
      case "witness-rejected":
        return "Admission denied.";
      case "verdict":
        return verdictOutcome?.headline || "Admission denied.";
    }
  })();

  const proofStatusText = (() => {
    if (stage === "preparing") return "Preparing credentials";
    if (stage === "proving") return "Generating Groth16 proof in Web Worker";
    if (stage === "funding") return "Funding disposable testnet fee account";
    if (stage === "submitting") return "Submitting transaction simulation";
    if (stage === "confirming") return "Awaiting Stellar ledger confirmation";
    if (stage === "witness-rejected") return "Rejected locally by circuit";
    if (verdict) {
      return verdict.accepted
        ? verdict.mode === "live"
          ? "Verified on-chain"
          : "Verified in RPC simulation only"
        : `Rejected (${verdict.error?.name || "Error"})`;
    }
    if (proofBundle) return `Ready (${proofBundle.elapsedMs} ms)`;
    return "Idle";
  })();

  const publicSignals = proofBundle?.publicSignals || [];
  const shortAccount = walletSession
    ? `${walletSession.publicKey.slice(0, 6)}…${walletSession.publicKey.slice(-6)}`
    : null;

  return (
    <div className="threshold-grid">
      {/* Left: Clean Product Pass + Chamber Selection */}
      <div className="ledger-column">
        <div className="ledger-block">
          <div className="step-header">
            <span className="step-kicker">Your pass</span>
            <span className="step-tag">Synthetic demonstration credential</span>
          </div>

          <div className="active-pass-card">
            <div className="active-pass-main">
              <span className="guest-emblem-wrap">
                <MaskEmblem personaId={persona.id} active />
                <span className="guest-roman" aria-hidden="true">
                  {PERSONA_ROMAN[persona.id]}
                </span>
              </span>
              <div>
                <h3 className="active-pass-name">{activeMaskName}</h3>
                <p className="guest-caption">{PERSONA_CREDENTIALS[persona.id]}</p>
                <p className="guest-caption active-pass-chamber">
                  Chamber: {chamberMeta.title} ·{" "}
                  <span data-status={activeAvailability}>
                    {chamberAvailabilityLabel(activeAvailability)}
                  </span>
                </p>
              </div>
            </div>

            <div className="active-pass-actions">
              <button
                type="button"
                className="link-action"
                disabled={isWorking}
                onClick={() => {
                  hasManualChamberRef.current = false;
                  setSelectedPersonaId((prev) =>
                    prev === "alice" ? "bob" : "alice"
                  );
                }}
              >
                {selectedPersonaId === "alice"
                  ? "Switch to pass #102"
                  : "Switch to pass #101"}
              </button>

              {passkey ? (
                <button
                  type="button"
                  className="link-action"
                  disabled={isWorking}
                  onClick={handleClearPasskey}
                >
                  <Fingerprint size={14} aria-hidden="true" />
                  <span>Passkey bound · Clear</span>
                </button>
              ) : (
                passkeySupported && (
                  <button
                    type="button"
                    className="link-action"
                    disabled={isWorking || passkeyBusy}
                    onClick={handleBindPasskey}
                  >
                    <Fingerprint size={14} aria-hidden="true" />
                    <span>
                      {passkeyBusy ? "Binding Passkey…" : "Bind device Passkey"}
                    </span>
                  </button>
                )
              )}
            </div>
          </div>

          <p className="block-note">
            Additional test masks, chambers, and proof-tampering scenarios are available inside
            Demonstration controls.
          </p>

          {passkeyNotice && (
            <p className="guest-caption">{passkeyNotice}</p>
          )}
        </div>
      </div>

      {/* Right: 1-Click Admission Pass */}
      <aside className="invitation-pass" aria-labelledby="pass-headline">
        <div className="pass-top">
          <div>
            <div className="guest-caption">
              {chamberMeta.title} · {chamberAvailabilityLabel(activeAvailability)}
            </div>
            <div className="guest-caption tabular">
              {snapshot
                ? `Snapshot #${snapshot.snapshotId} · Ledger ${snapshot.snapshotLedger.toLocaleString()}`
                : "Loading snapshot…"}
            </div>
          </div>
          <div className="wax-crest" aria-hidden="true">
            {PERSONA_ROMAN[persona.id]}
          </div>
        </div>

        <h3 id="pass-headline" className="pass-statement">
          {stageHeadline}
        </h3>

        {verdictOutcome?.subline && (
          <p className="pass-subline">{verdictOutcome.subline}</p>
        )}

        {(isWorking || stageNotice || verdictOutcome) && (
          <div
            className="verdict-banner verdict-arrive"
            data-tone={
              isWorking
                ? undefined
                : verdictOutcome
                ? verdictOutcome.tone
                : stageNotice?.tone
            }
          >
            <div className="status-head">
              {isWorking && (
                <Loader2 size={17} className="animate-spin" aria-hidden="true" />
              )}
              {stage === "verdict" && canUnlockAdmissionDoors(verdict) && (
                <ShieldCheck size={17} aria-hidden="true" />
              )}
              {((stage === "verdict" && !canUnlockAdmissionDoors(verdict)) ||
                stage === "witness-rejected" ||
                (stage === "idle" && stageNotice)) && (
                <ShieldAlert size={17} aria-hidden="true" />
              )}
              <span>
                {stage === "preparing" && "Preparing credentials..."}
                {stage === "proving" && "Generating proof..."}
                {stage === "funding" && "Creating disposable testnet pass..."}
                {stage === "submitting" && "Verifying admission..."}
                {stage === "confirming" && "Awaiting confirmation..."}
                {stage === "witness-rejected" && stageNotice?.headline}
                {stage === "idle" && stageNotice?.headline}
                {stage === "verdict" && verdictOutcome?.headline}
              </span>
            </div>

            {stage === "witness-rejected" && stageNotice && (
              <p className="status-detail">{stageNotice.detail}</p>
            )}
            {stage === "idle" && stageNotice && (
              <p className="status-detail">{stageNotice.detail}</p>
            )}
            {stage === "verdict" && verdictOutcome && (
              <p className="status-detail">{verdictOutcome.detail}</p>
            )}
          </div>
        )}

        <div className="hero-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => runAdmissionFlow("live")}
            disabled={!snapshot || isWorking || walletBusy}
          >
            {isWorking
              ? stageHeadline
              : verdict && canUnlockAdmissionDoors(verdict)
              ? "Present your invitation again"
              : "Present your invitation"}
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => runAdmissionFlow("simulate")}
            disabled={!snapshot || isWorking || walletBusy}
          >
            Simulate only (RPC)
          </button>
        </div>

        {/* Inline fee-payer strip — transparent about public testnet fee payer */}
        <div className="pass-account-strip">
          <div className="pass-account-row">
            <span className="guest-caption">
              {walletSession ? (
                <>
                  {walletSession.kind === "freighter"
                    ? "Freighter"
                    : "Disposable Pass"}{" "}
                  ·{" "}
                  <a
                    href={`${TESTNET_CONFIG.explorerBase}/account/${walletSession.publicKey}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                  >
                    {shortAccount}
                  </a>
                </>
              ) : (
                "Auto-creates Disposable Testnet Pass on click"
              )}
            </span>

            {walletSession ? (
              <button
                type="button"
                className="link-action"
                onClick={handleClearWallet}
                disabled={isWorking || walletBusy}
              >
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                className="link-action"
                onClick={handleConnectFreighter}
                disabled={walletBusy || isWorking}
              >
                <Wallet size={13} aria-hidden="true" />
                <span>
                  {walletBusyKind === "freighter"
                    ? "Connecting…"
                    : "Connect Freighter"}
                </span>
              </button>
            )}
          </div>

          <p className="pass-account-note">
            Mask secrets stay local; the testnet fee-paying account remains public on-ledger.
          </p>

          {walletError && (
            <p className="status-detail" style={{ color: "var(--color-danger)" }}>
              {walletError}
            </p>
          )}
        </div>

        {verdict && (
          <dl className="ledger-list">
            <div className="ledger-item">
              <dt>Outcome</dt>
              <dd>
                {canUnlockAdmissionDoors(verdict) ? (
                  <span style={{ color: "var(--color-success)" }}>
                    <CheckCircle2
                      size={15}
                      style={{ verticalAlign: "text-bottom", marginRight: "0.35rem" }}
                      aria-hidden="true"
                    />
                    Confirmed on-chain
                  </span>
                ) : verdict.mode === "simulate" && verdict.accepted ? (
                  <span style={{ color: "var(--color-warning)" }}>
                    Simulation only (doors sealed)
                  </span>
                ) : (
                  <span style={{ color: "var(--color-danger)" }}>
                    {verdict.error?.name}
                    {verdict.error?.code != null ? ` #${verdict.error.code}` : ""}
                  </span>
                )}
              </dd>
            </div>
            <div className="ledger-item">
              <dt>Nullifier</dt>
              <dd>{verdict.nullifierUsedAfter ? "Consumed on-chain" : "Not consumed"}</dd>
            </div>
            {verdict.txHash && (
              <div className="ledger-item">
                <dt>Transaction</dt>
                <dd className="mono">
                  <a href={verdict.explorerUrl} target="_blank" rel="noreferrer">
                    {verdict.txHash}
                  </a>
                </dd>
              </div>
            )}
          </dl>
        )}

        {verdict && (
          <div className="hero-actions">
            {canUnlockAdmissionDoors(verdict) && verdict.txHash && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() =>
                  onConfirmedAdmission({
                    chamberTitle: chamberMeta.title,
                    txHash: verdict.txHash!,
                    ledger: verdict.ledger,
                  })
                }
              >
                Open doors
              </button>
            )}
            <button
              type="button"
              className="btn-ghost"
              onClick={onInspectGatekeeper}
            >
              View Gatekeeper record
            </button>
          </div>
        )}

        {/* Collapsible evaluator controls (all 5 synthetic personas, chambers & G1 tampering) */}
        <details className="disclosure">
          <summary>Demonstration controls</summary>
          <div className="disclosure-body disclosure-stack">
            <div className="disclosure-section">
              <span className="guest-caption">Synthetic masks</span>
              <div className="guest-ledger" role="group" aria-label="Synthetic demonstration masks">
                {DEMO_PERSONAS.map((item) => {
                  const selected = item.id === selectedPersonaId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="guest-row guest-row-compact"
                      aria-pressed={selected}
                      disabled={isWorking}
                      onClick={() => {
                        hasManualChamberRef.current = false;
                        setSelectedPersonaId(item.id);
                      }}
                    >
                      <span className="guest-identity">
                        <span className="guest-roman" aria-hidden="true">
                          {PERSONA_ROMAN[item.id]}
                        </span>
                        <span className="guest-title guest-title-compact">
                          {item.displayName.replace(/^Guest [IV]+ — /, "")}
                        </span>
                      </span>
                      <span className="guest-status-tag">
                        {PERSONA_CREDENTIALS[item.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="disclosure-section">
              <span className="guest-caption">Chambers</span>
              <div className="chamber-grid" role="group" aria-label="Masquerade chambers">
                {MASQUERADE_CHAMBERS.map((c) => {
                  const cLive = chambers.find((x) => x.id === c.id);
                  const cStatus = deriveChamberAvailability({
                    rpcLoading,
                    liveChamber: cLive,
                    nullifierUsed: chamberUsedMap[c.id] ?? null,
                    checkingNullifiers: !nullifiersLoaded,
                  });
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="chamber-pill"
                      aria-pressed={c.id === selectedChamberId}
                      disabled={isWorking}
                      onClick={() => {
                        hasManualChamberRef.current = true;
                        onSelectChamber(c.id);
                      }}
                    >
                      <span className="chamber-pill-name">{c.title}</span>
                      <span className="chamber-pill-meta" data-status={cStatus}>
                        {chamberAvailabilityLabel(cStatus)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="tamper-switch">
              <input
                type="checkbox"
                checked={tamperEnabled}
                disabled={isWorking}
                onChange={(e) => setTamperEnabled(e.target.checked)}
              />
              <span>
                Tamper proof before submission (swaps G1 <span className="mono">a ↔ c</span> to
                trigger on-chain <span className="mono">#8 InvalidProof</span>)
              </span>
            </label>
            <p className="block-note">
              Ineligible masks fail locally in the circuit; tampered proofs fail on-chain pairing
              without consuming the nullifier; duplicate presentations trigger{" "}
              <span className="mono">#7 NullifierAlreadyUsed</span>.
            </p>
          </div>
        </details>

        <details className="disclosure">
          <summary>Proof details</summary>
          <div className="disclosure-body">
            <dl className="ledger-list">
              <div className="ledger-item">
                <dt>Status</dt>
                <dd>{proofStatusText}</dd>
              </div>
              {passkey && (
                <div className="ledger-item">
                  <dt>Device Passkey</dt>
                  <dd className="mono">
                    {passkey.label} ({passkey.credentialId.slice(0, 18)}…) — local WebAuthn lock
                  </dd>
                </div>
              )}
              <div className="ledger-item">
                <dt>1. nullifier</dt>
                <dd className="mono">{publicSignals[0] || proofBundle?.nullifier || nullifierPreview || "—"}</dd>
              </div>
              <div className="ledger-item">
                <dt>2. allowlistRoot</dt>
                <dd className="mono">{publicSignals[1] || snapshot?.allowlistRoot || "—"}</dd>
              </div>
              <div className="ledger-item">
                <dt>3. nftRoot</dt>
                <dd className="mono">{publicSignals[2] || snapshot?.nftRoot || "—"}</dd>
              </div>
              <div className="ledger-item">
                <dt>4. collectionId</dt>
                <dd className="mono">{publicSignals[3] || snapshot?.collectionId || "—"}</dd>
              </div>
              <div className="ledger-item">
                <dt>5. snapshotLedger</dt>
                <dd className="mono">
                  {publicSignals[4] || (snapshot ? String(snapshot.snapshotLedger) : "—")}
                </dd>
              </div>
              <div className="ledger-item">
                <dt>6. actionContext</dt>
                <dd className="mono">{publicSignals[5] || resolvedCtx || "—"}</dd>
              </div>
              {verdict?.txHash && (
                <div className="ledger-item">
                  <dt>Transaction hash</dt>
                  <dd className="mono">{verdict.txHash}</dd>
                </div>
              )}
              {verdict?.error && (
                <div className="ledger-item">
                  <dt>Contract error</dt>
                  <dd className="mono">
                    {verdict.error.name}
                    {verdict.error.code != null ? ` (#${verdict.error.code})` : ""}
                  </dd>
                </div>
              )}
              {proofBundle && (
                <>
                  <div className="ledger-item">
                    <dt>proof.a (G1)</dt>
                    <dd className="mono">{proofBundle.sorobanProof.a.slice(0, 44)}…</dd>
                  </div>
                  <div className="ledger-item">
                    <dt>proof.b (G2)</dt>
                    <dd className="mono">{proofBundle.sorobanProof.b.slice(0, 44)}…</dd>
                  </div>
                  <div className="ledger-item">
                    <dt>proof.c (G1)</dt>
                    <dd className="mono">{proofBundle.sorobanProof.c.slice(0, 44)}…</dd>
                  </div>
                </>
              )}
              <div className="ledger-item">
                <dt>EligibilityGate</dt>
                <dd className="mono">{CONTRACTS.eligibilityGate}</dd>
              </div>
              <div className="ledger-item">
                <dt>Groth16Verifier</dt>
                <dd className="mono">{CONTRACTS.verifier}</dd>
              </div>
            </dl>
          </div>
        </details>
      </aside>
    </div>
  );
}
