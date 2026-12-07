export interface RevelationTimelineConfig {
  /** Total scroll track height in svh units across Phase 01 + Phase 02. */
  trackHeightSvh: number;
  /** Phase 01 — Scroll progress [0..1] over which the initial arrow fades out. */
  arrowFade: {
    start: number;
    end: number;
    maxDriftPx: number;
    maxBlurPx: number;
  };
  /** Phase 01 -> 02 — Mask emergence, prominence, and fade into darkness. */
  mask: {
    silhouetteStart: number;
    surfaceEmergence: number;
    prominenceEnd: number;
    fadeOutStart: number;
    fadeOutEnd: number;
    initialScale: number;
    finalScale: number;
    settleOffsetPx: number;
  };
  /** Phase 01 -> 02 — First headline ("Behind every mask lies a proof.") */
  headline: {
    start: number;
    end: number;
    fadeOutStart: number;
    fadeOutEnd: number;
    initialDriftPx: number;
  };
  /** Interlude — Triggered "You must remember" line above Stellar Summit. */
  memoryPrompt: {
    resetBelow: number;
    triggerAt: number;
  };
  /** Phase 02 — Triggered Stellar Summit 2026 memory composition & shared exit. */
  summit: {
    resetBelow: number;
    triggerAt: number;
    fadeOutStart: number;
    fadeOutEnd: number;
  };
  /** Phase 03 — Triggered PageFlip album reveal, auto-open, spread advance, and exit. */
  album: {
    resetBelow: number;
    triggerAt: number;
    closeBelow: number;
    openAt: number;
    spread1Below: number;
    spread2At: number;
    fadeOutStart: number;
    fadeOutEnd: number;
  };
  /** Phase 04 — 3D Three.js Platinum Ticket breakout from the album to full-screen hero. */
  ticket: {
    warmAt: number;
    liftStart: number;
    captionResetBelow: number;
    captionTriggerAt: number;
    heroEnd: number;
    fadeOutStart: number;
    fadeOutEnd: number;
  };
  /** Phase 05 — The Threshold: closed ballroom doors emerging from center seam light. */
  threshold: {
    visibleAt: number;
    seamStart: number;
    seamEnd: number;
    doorStart: number;
    doorFull: number;
    approachStart: number;
    approachEnd: number;
    firstLineResetBelow: number;
    firstLineTriggerAt: number;
    firstLineExitAt: number;
    secondLineResetBelow: number;
    secondLineTriggerAt: number;
    actionResetBelow: number;
    actionTriggerAt: number;
  };
}

// Preserve exact effective scroll distances of Acts I-V (1320svh) while adding 480svh for The Threshold (1800svh total).
const LEGACY_SCROLL_SCALE = 1320 / 1800;
const fromLegacy = (t: number) => Number((t * LEGACY_SCROLL_SCALE).toFixed(4));

export const DEFAULT_REVELATION_CONFIG: RevelationTimelineConfig = {
  trackHeightSvh: 1900,
  arrowFade: {
    start: 0,
    end: fromLegacy(0.035),
    maxDriftPx: 18,
    maxBlurPx: 3,
  },
  mask: {
    silhouetteStart: fromLegacy(0.03),
    surfaceEmergence: fromLegacy(0.11),
    prominenceEnd: fromLegacy(0.19),
    fadeOutStart: fromLegacy(0.24),
    fadeOutEnd: fromLegacy(0.3),
    initialScale: 0.95,
    finalScale: 1,
    settleOffsetPx: -18,
  },
  headline: {
    start: fromLegacy(0.18),
    end: fromLegacy(0.23),
    fadeOutStart: fromLegacy(0.24),
    fadeOutEnd: fromLegacy(0.28),
    initialDriftPx: 18,
  },
  memoryPrompt: {
    resetBelow: fromLegacy(0.29),
    triggerAt: fromLegacy(0.33),
  },
  summit: {
    resetBelow: fromLegacy(0.37),
    triggerAt: fromLegacy(0.4),
    fadeOutStart: fromLegacy(0.48),
    fadeOutEnd: fromLegacy(0.54),
  },
  album: {
    resetBelow: fromLegacy(0.53),
    triggerAt: fromLegacy(0.56),
    closeBelow: fromLegacy(0.59),
    openAt: fromLegacy(0.61),
    spread1Below: fromLegacy(0.64),
    spread2At: fromLegacy(0.67),
    fadeOutStart: fromLegacy(0.74),
    fadeOutEnd: fromLegacy(0.8),
  },
  ticket: {
    warmAt: fromLegacy(0.65),
    liftStart: fromLegacy(0.725),
    captionResetBelow: fromLegacy(0.81),
    captionTriggerAt: fromLegacy(0.85),
    heroEnd: fromLegacy(0.88),
    fadeOutStart: fromLegacy(0.935),
    fadeOutEnd: fromLegacy(0.985),
  },
  threshold: {
    visibleAt: 0.735,
    seamStart: 0.742,
    seamEnd: 0.785,
    doorStart: 0.772,
    doorFull: 0.865,
    approachStart: 0.805,
    approachEnd: 0.905,
    firstLineResetBelow: 0.875,
    firstLineTriggerAt: 0.895,
    firstLineExitAt: 0.93,
    secondLineResetBelow: 0.915,
    secondLineTriggerAt: 0.94,
    actionResetBelow: 0.935,
    actionTriggerAt: 0.958,
  },
};

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function rangeProgress(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return clamp01((progress - start) / (end - start));
}

export function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}
