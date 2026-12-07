"use client";

import { useRef } from "react";
import { SummitArrow, SummitClimbArrow } from "./SummitArrow";

export interface SummitMemoryHandles {
  root: HTMLDivElement | null;
  exitWrap: HTMLDivElement | null;
}

interface SummitMemoryLayerProps {
  rememberText?: string;
  onRefsReady?: (handles: SummitMemoryHandles) => void;
}

export function SummitMemoryLayer({
  rememberText = "You must remember",
  onRefsReady,
}: SummitMemoryLayerProps) {
  const handlesRef = useRef<SummitMemoryHandles>({
    root: null,
    exitWrap: null,
  });

  const notify = () => {
    if (onRefsReady) {
      onRefsReady(handlesRef.current);
    }
  };

  return (
    <div
      ref={(el) => {
        handlesRef.current.root = el;
        notify();
      }}
      data-remember="false"
      data-summit="false"
      className="summit-memory-layer"
    >
      <div
        ref={(el) => {
          handlesRef.current.exitWrap = el;
          notify();
        }}
        className="summit-exit-wrap"
      >
        <div
          className="summit-wordmark-stack"
          aria-label={`${rememberText}. Stellar Summit 2026`}
        >
          <p className="summit-remember-line">{rememberText}</p>
          <div className="summit-wordmark-top">
            <span className="summit-wordmark-lines">
              <span className="summit-wordmark-stellar">STELLAR</span>
              <span className="summit-wordmark-mid">SUMMIT</span>
              <span className="summit-bottom-row">
                <span className="summit-climb-glyph">
                  <SummitClimbArrow />
                </span>
                <span className="summit-wordmark-year">2026</span>
              </span>
            </span>
            <span className="summit-accent-glyph">
              <SummitArrow size={64} strokeWidth={3.1} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
