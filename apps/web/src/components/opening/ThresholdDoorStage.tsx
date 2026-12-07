"use client";

import { useEffect, useRef, useState } from "react";

export type ThresholdStatementStage = "idle" | "first" | "second";

export interface ThresholdDoorHandle {
  root: HTMLDivElement | null;
  architecture: HTMLDivElement | null;
  image: HTMLImageElement | null;
  seamLight: HTMLDivElement | null;
  localGlow: HTMLDivElement | null;
}

interface ThresholdDoorStageProps {
  visible: boolean;
  statementStage: ThresholdStatementStage;
  actionReady: boolean;
  onRefsReady?: (handles: ThresholdDoorHandle) => void;
}

export function ThresholdDoorStage({
  visible,
  statementStage,
  actionReady,
  onRefsReady,
}: ThresholdDoorStageProps) {
  const [admissionRequested, setAdmissionRequested] = useState(false);

  const handlesRef = useRef<ThresholdDoorHandle>({
    root: null,
    architecture: null,
    image: null,
    seamLight: null,
    localGlow: null,
  });

  useEffect(() => {
    if (onRefsReady) {
      onRefsReady(handlesRef.current);
    }
  }, [onRefsReady]);

  // Reset temporary admission request if visitor retreats well above the threshold
  useEffect(() => {
    if (!visible && admissionRequested) {
      setAdmissionRequested(false);
    }
  }, [visible, admissionRequested]);

  const handleRequestAdmission = () => {
    setAdmissionRequested(true);
    const target = document.getElementById("admission-interior");
    if (!target) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "start",
    });
    const heading = target.querySelector<HTMLElement>("[data-admission-focus]");
    if (heading) {
      window.setTimeout(
        () => heading.focus({ preventScroll: true }),
        reduced ? 0 : 480
      );
    }
  };

  return (
    <div
      ref={(el) => {
        handlesRef.current.root = el;
      }}
      data-visible={visible ? "true" : "false"}
      data-statement={statementStage}
      data-action={actionReady ? "true" : "false"}
      data-requested={admissionRequested ? "true" : "false"}
      className="threshold-layer"
    >
      {/* Layer 2–3: Monumental Closed Venetian Doors & Architectural Frame */}
      <div
        ref={(el) => {
          handlesRef.current.architecture = el;
        }}
        className="threshold-architecture"
      >
        <img
          ref={(el) => {
            handlesRef.current.image = el;
          }}
          src="/images/threshold-doors.jpg"
          alt="Closed dark walnut and antique gold double ballroom doors with faint warm candlelight escaping along the center seam"
          className="threshold-door-img"
        />

        {/* Layer 4a: Expanding radial illumination originating from the center seam */}
        <div
          ref={(el) => {
            handlesRef.current.localGlow = el;
          }}
          className="threshold-local-glow"
          aria-hidden="true"
        />

        {/* Layer 4b: Isolated vertical warm seam line appearing out of darkness first */}
        <div
          ref={(el) => {
            handlesRef.current.seamLight = el;
          }}
          className="threshold-seam-light"
          aria-hidden="true"
        />

        {/* Layer 5: Obsidian surround & foreground threshold shadow */}
        <div className="threshold-vignette" aria-hidden="true" />
      </div>

      {/* Layer 6–7: Narrative Statements & The First Intentional Interaction */}
      <div className="threshold-narrative">
        <div className="threshold-statements" aria-live="polite">
          <p className="threshold-statement threshold-statement-first">
            Not everyone may enter.
          </p>
          <p className="threshold-statement threshold-statement-second">
            <span>Here, names are irrelevant.</span>
            <span>Only proof grants passage.</span>
          </p>
        </div>

        <div className="threshold-action-slot">
          <button
            type="button"
            className="threshold-admission-btn"
            aria-pressed={admissionRequested}
            onClick={handleRequestAdmission}
            disabled={!actionReady}
          >
            <span>Request admission</span>
          </button>

          <p
            className="threshold-request-note"
            aria-live="polite"
            data-shown={admissionRequested ? "true" : "false"}
          >
            Stepping to the threshold desk below. The doors remain sealed until an
            eligible proof is confirmed on-chain.
          </p>
        </div>
      </div>
    </div>
  );
}

