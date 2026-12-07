import { TESTNET_CONFIG } from "@/lib/config/contracts";
import type {
  ClaimSubmissionResult,
  OnChainAdmissionEvent,
} from "@/lib/stellar/soroban";

export interface AdmissionLogEntry {
  id: string;
  timestamp: string;
  chamberTitle: string;
  actionContext: string;
  nullifier: string;
  tampered: boolean;
  result: ClaimSubmissionResult;
}

interface AdmissionDeskProps {
  entries: AdmissionLogEntry[];
  selectedChamberTitle: string;
  onChainEvents: OnChainAdmissionEvent[];
  eventsLoading: boolean;
  eventsUnavailableReason?: string;
  onSwitchToGuest: () => void;
}

export function AdmissionDesk({
  entries,
  selectedChamberTitle,
  onChainEvents,
  eventsLoading,
  eventsUnavailableReason,
  onSwitchToGuest,
}: AdmissionDeskProps) {
  const latest = entries[0] || null;
  const isConfirmedAccept =
    latest?.result.mode === "live" && latest?.result.accepted === true;
  const isSimOnlyAccept =
    latest?.result.mode === "simulate" && latest?.result.accepted === true;

  const verdictLabel = !latest
    ? "Awaiting proof presentation"
    : isConfirmedAccept
    ? "ADMISSION GRANTED"
    : isSimOnlyAccept
    ? "SIMULATION ONLY — NOT ADMITTED"
    : "ADMISSION DENIED";

  const transactionStatusLabel = !latest
    ? "Not submitted"
    : latest.result.mode === "simulate"
    ? "Simulated (RPC dry-run)"
    : latest.result.accepted
    ? "Confirmed on Stellar Testnet"
    : "Rejected on-chain";

  return (
    <div className="ledger-column">
      <div className="ledger-block">
        <p className="gatekeeper-kicker">{verdictLabel}</p>
        <h3 className="figure-value" style={{ maxWidth: "24ch" }}>
          {!latest
            ? selectedChamberTitle
            : isConfirmedAccept
            ? `${latest.chamberTitle} — Eligibility verified`
            : isSimOnlyAccept
            ? `${latest.chamberTitle} — Simulation passed`
            : latest.result.error?.headline || "Admission denied."}
        </h3>

        {isConfirmedAccept && (
          <ul className="gatekeeper-checks">
            <li>Eligibility verified</li>
            <li>Invitation consumed</li>
            <li>Transaction confirmed</li>
          </ul>
        )}

        <p className="block-note">
          {!latest
            ? "The Gatekeeper receives only zero-knowledge validity, action context, and nullifier state — never persona names or witness secrets."
            : isConfirmedAccept
            ? "Verified against EligibilityGate without disclosing identity commitment, secret, salt, Merkle branch, or Platinum token ID."
            : isSimOnlyAccept
            ? "Simulation passed against Soroban RPC. No transaction was signed, no nullifier was consumed, and the doors remain sealed."
            : latest.result.error?.recovery ||
              "Verification rejected before consuming the invitation."}
        </p>

        {!latest && (
          <div>
            <button type="button" className="btn-ghost" onClick={onSwitchToGuest}>
              Return to Guest
            </button>
          </div>
        )}
      </div>

      {latest && (
        <dl className="ledger-list">
          <div className="ledger-item">
            <dt>Selected chamber</dt>
            <dd>{latest.chamberTitle}</dd>
          </div>
          <div className="ledger-item">
            <dt>Verification result</dt>
            <dd>
              {latest.result.accepted
                ? latest.result.mode === "live"
                  ? "Groth16 pairing accepted"
                  : "Simulated accept (not committed)"
                : `${latest.result.error?.name || "Rejected"}${
                    latest.result.error?.code != null
                      ? ` (#${latest.result.error.code})`
                      : ""
                  }`}
            </dd>
          </div>
          <div className="ledger-item">
            <dt>Transaction status</dt>
            <dd>{transactionStatusLabel}</dd>
          </div>
          <div className="ledger-item">
            <dt>Invitation nullifier</dt>
            <dd className="mono">{latest.nullifier}</dd>
          </div>
          <div className="ledger-item">
            <dt>Replay protection</dt>
            <dd>
              {latest.result.nullifierUsedAfter ? "Invitation consumed" : "Not consumed"}
            </dd>
          </div>
          {latest.result.txHash && (
            <div className="ledger-item">
              <dt>Transaction hash</dt>
              <dd className="mono">
                <a
                  href={`${TESTNET_CONFIG.explorerBase}/tx/${latest.result.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {latest.result.txHash}
                </a>
              </dd>
            </div>
          )}
          <div className="ledger-item">
            <dt>Witness privacy</dt>
            <dd>
              Private inputs redacted by circuit: identitySecret, identityCommitment,
              allowlistSalt, tokenId, and Merkle paths remain hidden.
            </dd>
          </div>
        </dl>
      )}

      <div className="ledger-block">
        <h3 className="block-heading">Session presentations</h3>
        {entries.length === 0 ? (
          <p className="block-note">No proof submissions recorded in this browser session yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Chamber</th>
                  <th>Nullifier</th>
                  <th>Mode</th>
                  <th className="num-col">Result</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="mono tabular">{entry.timestamp}</td>
                    <td>{entry.chamberTitle}</td>
                    <td className="mono">{entry.nullifier.slice(0, 18)}…</td>
                    <td>{entry.result.mode === "live" ? "On-chain" : "Simulation"}</td>
                    <td className="num-col">
                      {entry.result.accepted
                        ? entry.result.mode === "live"
                          ? "Granted"
                          : "Sim passed"
                        : entry.result.error?.name || "Denied"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="ledger-block">
        <h3 className="block-heading">Recent on-chain admissions</h3>
        {eventsLoading ? (
          <p className="block-note">Querying EligibilityClaimed events from Stellar Testnet RPC…</p>
        ) : eventsUnavailableReason ? (
          <p className="block-note">
            On-chain admission history unavailable ({eventsUnavailableReason}).
          </p>
        ) : onChainEvents.length === 0 ? (
          <p className="block-note">
            No recent EligibilityClaimed events returned within the testnet RPC retention window.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ledger</th>
                  <th>Chamber</th>
                  <th>Snapshot</th>
                  <th>Nullifier</th>
                  <th className="num-col">Transaction</th>
                </tr>
              </thead>
              <tbody>
                {onChainEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono tabular">{ev.ledger.toLocaleString()}</td>
                    <td>{ev.chamberTitle}</td>
                    <td className="mono tabular">#{ev.snapshotId}</td>
                    <td className="mono">{ev.nullifier.slice(0, 18)}…</td>
                    <td className="num-col mono">
                      {ev.txHash ? (
                        <a
                          href={`${TESTNET_CONFIG.explorerBase}/tx/${ev.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {ev.txHash.slice(0, 10)}…
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
