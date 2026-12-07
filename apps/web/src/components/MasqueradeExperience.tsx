"use client";

import { useCallback, useState, useEffect } from "react";
import { MASQUERADE_CHAMBERS } from "@/lib/config/contracts";
import type { PublicSnapshot } from "@/lib/zk/crypto";
import {
  fetchGateOverview,
  fetchRecentAdmissions,
  type GateOverview,
  type OnChainAdmissionEvent,
} from "@/lib/stellar/soroban";
import { GuestPortal } from "./GuestPortal";
import { AdmissionDesk, type AdmissionLogEntry } from "./AdmissionDesk";
import { OrganizerPanel } from "./OrganizerPanel";
import {
  AdmissionDoorsCeremony,
  type ConfirmedAdmissionRecord,
} from "./AdmissionDoorsCeremony";

type Perspective = "guest" | "gatekeeper" | "organizer";

export function MasqueradeExperience() {
  const [perspective, setPerspective] = useState<Perspective>("guest");
  const [selectedChamberId, setSelectedChamberId] =
    useState<string>("grand-ball");

  const [snapshot, setSnapshot] = useState<PublicSnapshot | null>(null);
  const [overview, setOverview] = useState<GateOverview | null>(null);
  const [rpcLoading, setRpcLoading] = useState<boolean>(true);
  const [rpcError, setRpcError] = useState<string | null>(null);

  const [logEntries, setLogEntries] = useState<AdmissionLogEntry[]>([]);
  const [onChainEvents, setOnChainEvents] = useState<OnChainAdmissionEvent[]>(
    []
  );
  const [eventsLoading, setEventsLoading] = useState<boolean>(true);
  const [eventsUnavailableReason, setEventsUnavailableReason] = useState<
    string | undefined
  >(undefined);

  const [confirmedAdmission, setConfirmedAdmission] =
    useState<ConfirmedAdmissionRecord | null>(null);

  const loadState = useCallback(async () => {
    setRpcLoading(true);
    setEventsLoading(true);
    setRpcError(null);
    try {
      const [snapRes, gateData] = await Promise.all([
        fetch("/demo/snapshot.json").then((r) => {
          if (!r.ok) {
            throw new Error(`Failed to load snapshot manifest (${r.status})`);
          }
          return r.json() as Promise<PublicSnapshot>;
        }),
        fetchGateOverview(),
      ]);
      setSnapshot(snapRes);
      setOverview(gateData);

      const feed = await fetchRecentAdmissions(gateData.latestLedger);
      setOnChainEvents(feed.events);
      setEventsUnavailableReason(feed.unavailableReason);
    } catch (err) {
      setRpcError(err instanceof Error ? err.message : String(err));
    } finally {
      setRpcLoading(false);
      setEventsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  function handleRecordAdmission(entry: AdmissionLogEntry) {
    setLogEntries((prev) => [entry, ...prev].slice(0, 12));
    fetchGateOverview()
      .then((data) => {
        setOverview(data);
        return fetchRecentAdmissions(data.latestLedger);
      })
      .then((feed) => {
        setOnChainEvents(feed.events);
        setEventsUnavailableReason(feed.unavailableReason);
      })
      .catch(() => {});
  }

  const handleDismissCeremony = useCallback(() => {
    setConfirmedAdmission(null);
  }, []);

  const selectedChamberTitle =
    MASQUERADE_CHAMBERS.find((c) => c.id === selectedChamberId)?.title ||
    MASQUERADE_CHAMBERS[0].title;

  return (
    <section id="admission-interior" className="section">
      <div className="container">
        <div className="section-bar">
          <div>
            <h2
              className="section-title"
              tabIndex={-1}
              data-admission-focus=""
            >
              Admission
            </h2>
          </div>

          <div className="tablist" role="tablist" aria-label="Application perspective">
            <button
              type="button"
              role="tab"
              aria-selected={perspective === "guest"}
              className="tab-btn"
              onClick={() => setPerspective("guest")}
            >
              Guest
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={perspective === "gatekeeper"}
              className="tab-btn"
              onClick={() => setPerspective("gatekeeper")}
            >
              Gatekeeper ({logEntries.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={perspective === "organizer"}
              className="tab-btn"
              onClick={() => setPerspective("organizer")}
            >
              Organizer
            </button>
          </div>
        </div>

        {perspective === "guest" && (
          <GuestPortal
            snapshot={snapshot}
            chambers={overview?.chambers || []}
            rpcLoading={rpcLoading}
            selectedChamberId={selectedChamberId}
            onSelectChamber={setSelectedChamberId}
            onRecordAdmission={handleRecordAdmission}
            onConfirmedAdmission={setConfirmedAdmission}
            onInspectGatekeeper={() => setPerspective("gatekeeper")}
          />
        )}

        {perspective === "gatekeeper" && (
          <AdmissionDesk
            entries={logEntries}
            selectedChamberTitle={selectedChamberTitle}
            onChainEvents={onChainEvents}
            eventsLoading={eventsLoading}
            eventsUnavailableReason={eventsUnavailableReason}
            onSwitchToGuest={() => setPerspective("guest")}
          />
        )}

        {perspective === "organizer" && (
          <OrganizerPanel
            overview={overview}
            loading={rpcLoading}
            error={rpcError}
            onRefresh={loadState}
          />
        )}
      </div>

      <AdmissionDoorsCeremony
        admission={confirmedAdmission}
        onDismiss={handleDismissCeremony}
      />
    </section>
  );
}
