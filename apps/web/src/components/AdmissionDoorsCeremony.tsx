"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

export interface ConfirmedAdmissionRecord {
  chamberTitle: string;
  txHash: string;
  ledger?: number;
}

interface AdmissionDoorsCeremonyProps {
  admission: ConfirmedAdmissionRecord | null;
  onDismiss: () => void;
}

type CeremonyPhase = "seam" | "opening" | "open";

export function AdmissionDoorsCeremony({
  admission,
  onDismiss,
}: AdmissionDoorsCeremonyProps) {
  const [phase, setPhase] = useState<CeremonyPhase>("seam");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrExpanded, setQrExpanded] = useState<boolean>(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const qrExpandedRef = useRef(qrExpanded);
  qrExpandedRef.current = qrExpanded;

  const admissionKey = admission?.txHash ?? null;
  const chamberTitle = admission?.chamberTitle ?? "";

  useEffect(() => {
    if (!admissionKey) {
      setPhase("seam");
      setQrDataUrl("");
      setQrExpanded(false);
      return;
    }

    let cancelled = false;
    setQrExpanded(false);

    const passPayload = `masquerade://entry?chamber=${encodeURIComponent(
      chamberTitle
    )}&ref=${admissionKey.slice(0, 16)}`;

    QRCode.toDataURL(passPayload, {
      width: 512,
      margin: 1,
      color: {
        dark: "#100e0c",
        light: "#e8dfcf",
      },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (qrExpandedRef.current) {
          setQrExpanded(false);
        } else {
          onDismissRef.current();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (reducedMotion) {
      setPhase("open");
      return () => {
        cancelled = true;
        window.removeEventListener("keydown", onKeyDown);
      };
    }

    setPhase("seam");
    const t1 = window.setTimeout(() => setPhase("opening"), 520);
    const t2 = window.setTimeout(() => setPhase("open"), 1950);

    return () => {
      cancelled = true;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [admissionKey, chamberTitle]);

  if (!admission) {
    return null;
  }

  return (
    <div
      className="ceremony-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ceremony-headline"
      data-phase={phase}
    >
      <div className="ceremony-door-frame" aria-hidden="true">
        <div className="ceremony-interior-glow" />

        <div className="ceremony-leaves-perspective">
          <div className="ceremony-leaf ceremony-leaf-left">
            <img
              src="/images/threshold-doors.jpg"
              alt=""
              className="ceremony-door-img"
            />
          </div>
          <div className="ceremony-leaf ceremony-leaf-right">
            <img
              src="/images/threshold-doors.jpg"
              alt=""
              className="ceremony-door-img"
            />
          </div>
        </div>

        <img
          src="/images/threshold-doors.jpg"
          alt=""
          className="ceremony-arch-surround"
        />

        <div className="ceremony-seam-beam" />
        <div className="ceremony-vignette" />
      </div>

      <div className="ceremony-content">
        {qrDataUrl && (
          <button
            type="button"
            className="ceremony-qr-frame"
            onClick={() => setQrExpanded(true)}
            aria-expanded={qrExpanded}
            aria-label={`Enlarge entrance QR code for ${admission.chamberTitle}`}
          >
            <img
              src={qrDataUrl}
              alt={`Entrance QR pass for ${admission.chamberTitle}`}
              width={152}
              height={152}
              className="ceremony-qr-img"
            />
            <span className="ceremony-qr-caption">
              Show at entrance · Click to enlarge
            </span>
          </button>
        )}

        <p className="ceremony-eyebrow">{admission.chamberTitle}</p>
        <h2 id="ceremony-headline" className="ceremony-headline">
          Welcome to the Masquerade.
        </h2>
        <p className="ceremony-meta">You may enter.</p>
      </div>

      {qrExpanded && qrDataUrl && (
        <div
          className="ceremony-qr-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged entrance QR code"
          onClick={() => setQrExpanded(false)}
        >
          <button
            type="button"
            className="ceremony-qr-enlarged"
            onClick={(e) => {
              e.stopPropagation();
              setQrExpanded(false);
            }}
            aria-label="Close enlarged QR code"
          >
            <img
              src={qrDataUrl}
              alt={`Enlarged entrance QR pass for ${admission.chamberTitle}`}
              width={360}
              height={360}
              className="ceremony-qr-img-large"
            />
            <span className="ceremony-qr-large-title">
              {admission.chamberTitle}
            </span>
            <span className="ceremony-qr-caption">
              Show this QR code at the entrance · Click to close
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
