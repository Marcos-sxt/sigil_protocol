import { ExternalLink, RefreshCw } from "lucide-react";
import { CONTRACTS, TESTNET_CONFIG } from "@/lib/config/contracts";
import type { GateOverview } from "@/lib/stellar/soroban";

interface OrganizerPanelProps {
  overview: GateOverview | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function OrganizerPanel({
  overview,
  loading,
  error,
  onRefresh,
}: OrganizerPanelProps) {
  const enabledCount = overview
    ? overview.chambers.filter((c) => c.enabled).length
    : 0;

  return (
    <div className="ledger-column">
      <div className="hero-actions" style={{ justifyContent: "space-between", width: "100%" }}>
        <p className="block-note">
          Read-only inspection against Stellar Testnet RPC. Snapshot publishing and context changes
          remain protected by <span className="mono">admin.require_auth()</span>.
        </p>
        <button
          type="button"
          className="btn-ghost"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={15} aria-hidden="true" />
          <span>{loading ? "Refreshing…" : "Refresh RPC"}</span>
        </button>
      </div>

      {error && (
        <div className="verdict-banner" data-tone="danger">
          <div className="status-head">Network unavailable</div>
          <p className="status-detail">{error}</p>
        </div>
      )}

      {overview && (
        <div className="figures-strip">
          <div className="figure-cell">
            <span className="figure-value">
              #{overview.snapshot?.snapshot_id ?? overview.latestSnapshotId}
            </span>
            <span className="figure-label">
              {overview.snapshot?.active ? "Active snapshot" : "Revoked snapshot"}
            </span>
          </div>
          <div className="figure-cell">
            <span className="figure-value">
              {Number(overview.snapshot?.snapshot_ledger || 0).toLocaleString()}
            </span>
            <span className="figure-label">Snapshot ledger</span>
          </div>
          <div className="figure-cell">
            <span className="figure-value">
              {overview.latestLedger.toLocaleString()}
            </span>
            <span className="figure-label">Latest ledger</span>
          </div>
          <div className="figure-cell">
            <span className="figure-value">
              {enabledCount} / {overview.chambers.length}
            </span>
            <span className="figure-label">Authorized chambers</span>
          </div>
        </div>
      )}

      {overview && (
        <div className="ledger-block">
          <h3 className="block-heading">Chambers and admission counts</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Chamber</th>
                  <th>Action context label</th>
                  <th>Status</th>
                  <th className="num-col">Admissions</th>
                </tr>
              </thead>
              <tbody>
                {overview.chambers.map((c) => (
                  <tr key={c.id}>
                    <td>{c.title}</td>
                    <td className="mono">{c.label}</td>
                    <td>{c.enabled ? "Enabled" : "Disabled"}</td>
                    <td className="num-col mono">{c.claimCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="ledger-block">
        <h3 className="block-heading">Deployed contracts and snapshot roots</h3>
        <dl className="ledger-list">
          <div className="ledger-item">
            <dt>EligibilityGate</dt>
            <dd className="mono">
              <a
                href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.eligibilityGate}`}
                target="_blank"
                rel="noreferrer"
              >
                {CONTRACTS.eligibilityGate}
              </a>
            </dd>
          </div>
          <div className="ledger-item">
            <dt>Groth16Verifier</dt>
            <dd className="mono">
              <a
                href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.verifier}`}
                target="_blank"
                rel="noreferrer"
              >
                {CONTRACTS.verifier}
              </a>
            </dd>
          </div>
          <div className="ledger-item">
            <dt>Platinum NFT</dt>
            <dd className="mono">
              <a
                href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.nftDemo}`}
                target="_blank"
                rel="noreferrer"
              >
                {CONTRACTS.nftDemo}
              </a>
            </dd>
          </div>
          <div className="ledger-item">
            <dt>Allowlist root</dt>
            <dd className="mono">{overview?.snapshot?.allowlist_root ?? "—"}</dd>
          </div>
          <div className="ledger-item">
            <dt>NFT root</dt>
            <dd className="mono">{overview?.snapshot?.nft_root ?? "—"}</dd>
          </div>
          <div className="ledger-item">
            <dt>Collection ID</dt>
            <dd className="mono">{overview?.snapshot?.collection_id ?? "—"}</dd>
          </div>
        </dl>

        <div>
          <a
            href={`${TESTNET_CONFIG.explorerBase}/contract/${CONTRACTS.eligibilityGate}`}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost"
          >
            <span>Inspect contract on Stellar Expert</span>
            <ExternalLink size={15} aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
