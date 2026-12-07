"use client";

import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_REVELATION_CONFIG,
  clamp01,
  rangeProgress,
  smoothstep,
  type RevelationTimelineConfig,
} from "./revelationConfig";
import { MaskStageAsset, type MaskStageHandle } from "./MaskStageAsset";
import {
  SummitMemoryLayer,
  type SummitMemoryHandles,
} from "./SummitMemoryLayer";
import {
  AlbumBookStage,
  type AlbumBookHandle,
  type AlbumTargetStage,
} from "./AlbumBookStage";
import {
  PlatinumTicketStage,
  type PlatinumTicketHandle,
  type TicketTakeoffRect,
} from "./PlatinumTicketStage";
import {
  ThresholdDoorStage,
  type ThresholdDoorHandle,
  type ThresholdStatementStage,
} from "./ThresholdDoorStage";

interface FirstRevelationProps {
  config?: RevelationTimelineConfig;
  headline?: string;
  rememberText?: string;
}

export function FirstRevelation({
  config = DEFAULT_REVELATION_CONFIG,
  headline = "Behind every mask lies a proof.",
  rememberText = "You must remember",
}: FirstRevelationProps) {
  const trackRef = useRef<HTMLElement | null>(null);
  const arrowRef = useRef<HTMLDivElement | null>(null);
  const headlineRef = useRef<HTMLHeadingElement | null>(null);
  const maskHandlesRef = useRef<MaskStageHandle>({
    root: null,
    image: null,
    keyLight: null,
  });
  const summitHandlesRef = useRef<SummitMemoryHandles>({
    root: null,
    exitWrap: null,
  });
  const albumHandleRef = useRef<AlbumBookHandle | null>(null);
  const albumStateRef = useRef<{
    visible: boolean;
    stage: AlbumTargetStage;
    lifted: boolean;
    ticketWarm: boolean;
    ticketCaption: boolean;
  }>({
    visible: false,
    stage: "cover",
    lifted: false,
    ticketWarm: false,
    ticketCaption: false,
  });
  const [albumVisible, setAlbumVisible] = useState(false);
  const [albumStage, setAlbumStage] = useState<AlbumTargetStage>("cover");
  const [platinumLifted, setPlatinumLifted] = useState(false);
  const [ticketActive, setTicketActive] = useState(false);
  const [ticketCaptionVisible, setTicketCaptionVisible] = useState(false);

  const ticketHandleRef = useRef<PlatinumTicketHandle | null>(null);
  const takeoffOriginRef = useRef<TicketTakeoffRect | null>(null);
  const lastProgressRef = useRef(0);

  const thresholdHandleRef = useRef<ThresholdDoorHandle>({
    root: null,
    architecture: null,
    image: null,
    seamLight: null,
    localGlow: null,
  });
  const maskRevealedRef = useRef(false);
  const thresholdStateRef = useRef<{
    visible: boolean;
    statement: ThresholdStatementStage;
    action: boolean;
  }>({
    visible: false,
    statement: "idle",
    action: false,
  });
  const [thresholdVisible, setThresholdVisible] = useState(false);
  const [thresholdStatement, setThresholdStatement] =
    useState<ThresholdStatementStage>("idle");
  const [thresholdActionReady, setThresholdActionReady] = useState(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const applyProgress = (rawProgress: number) => {
      const p = clamp01(rawProgress);
      lastProgressRef.current = p;

      // Phase 01 — Scene 01 -> 02: Initial arrow disappears smoothly with scroll
      const arrowOut = smoothstep(
        rangeProgress(p, config.arrowFade.start, config.arrowFade.end)
      );
      if (arrowRef.current) {
        const opacity = 1 - arrowOut;
        const drift = arrowOut * config.arrowFade.maxDriftPx;
        const blur = arrowOut * config.arrowFade.maxBlurPx;
        arrowRef.current.style.opacity = opacity.toFixed(4);
        arrowRef.current.style.transform = `translate3d(-50%, calc(-50% + ${drift.toFixed(2)}px), 0)`;
        arrowRef.current.style.filter =
          blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
        arrowRef.current.style.visibility =
          opacity > 0.001 ? "visible" : "hidden";
      }

      // Phase 01 — Scene 02 -> 03: Mask triggers cleanly in full on scroll, holds, then fades out
      const maskResetAt = config.mask.silhouetteStart * 0.45;
      if (!maskRevealedRef.current && p >= config.mask.silhouetteStart) {
        maskRevealedRef.current = true;
      } else if (maskRevealedRef.current && p < maskResetAt) {
        maskRevealedRef.current = false;
      }
      const maskRevealed = maskRevealedRef.current;

      const maskFadeOut = smoothstep(
        rangeProgress(p, config.mask.fadeOutStart, config.mask.fadeOutEnd)
      );

      const headlineIn = smoothstep(
        rangeProgress(p, config.headline.start, config.headline.end)
      );
      const headlineOut = smoothstep(
        rangeProgress(p, config.headline.fadeOutStart, config.headline.fadeOutEnd)
      );

      const { root, image, keyLight } = maskHandlesRef.current;
      if (root) {
        root.dataset.revealed = maskRevealed ? "true" : "false";
        if (maskFadeOut > 0.001) {
          const opacity = maskRevealed ? 1 - maskFadeOut : 0;
          const scale = config.mask.finalScale - maskFadeOut * 0.035;
          const settleY =
            headlineIn * config.mask.settleOffsetPx - maskFadeOut * 14;
          root.style.opacity = opacity.toFixed(4);
          root.style.transform = `translate3d(0, ${settleY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
          root.style.visibility = opacity > 0.001 ? "visible" : "hidden";
        } else {
          root.style.opacity = "";
          root.style.visibility = "";
          root.style.transform =
            maskRevealed && headlineIn > 0.001
              ? `translate3d(0, ${(headlineIn * config.mask.settleOffsetPx).toFixed(2)}px, 0) scale(${config.mask.finalScale})`
              : "";
        }
      }

      if (image) {
        if (maskFadeOut > 0.001) {
          const brightness = 1.04 * (1 - maskFadeOut * 0.72);
          image.style.filter = `brightness(${brightness.toFixed(3)}) contrast(1.06) saturate(1.03)`;
        } else {
          image.style.filter = "";
        }
      }

      if (keyLight) {
        if (maskFadeOut > 0.001) {
          keyLight.style.opacity = (0.42 * (1 - maskFadeOut)).toFixed(4);
        } else {
          keyLight.style.opacity = "";
        }
      }

      if (headlineRef.current) {
        const opacity = headlineIn * (1 - headlineOut);
        const y =
          (1 - headlineIn) * config.headline.initialDriftPx - headlineOut * 12;
        headlineRef.current.style.opacity = opacity.toFixed(4);
        headlineRef.current.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
        headlineRef.current.style.visibility =
          opacity > 0.001 ? "visible" : "hidden";
      }

      // Interlude & Phase 02 — Trigger "You must remember" above Stellar Summit, then keep both visible until scrolling out
      const summit = summitHandlesRef.current;
      if (summit.root) {
        const rememberOn = summit.root.dataset.remember === "true";
        if (!rememberOn && p >= config.memoryPrompt.triggerAt) {
          summit.root.dataset.remember = "true";
        } else if (rememberOn && p < config.memoryPrompt.resetBelow) {
          summit.root.dataset.remember = "false";
        }

        const summitOn = summit.root.dataset.summit === "true";
        if (!summitOn && p >= config.summit.triggerAt) {
          summit.root.dataset.summit = "true";
          summit.root.style.pointerEvents = "auto";
        } else if (summitOn && p < config.summit.resetBelow) {
          summit.root.dataset.summit = "false";
          summit.root.style.pointerEvents = "none";
        }
      }

      if (summit.exitWrap) {
        const fadeOut = smoothstep(
          rangeProgress(p, config.summit.fadeOutStart, config.summit.fadeOutEnd)
        );
        const exitY = -18 * fadeOut;
        const vis = 1 - fadeOut;
        summit.exitWrap.style.opacity = vis.toFixed(4);
        summit.exitWrap.style.transform = `translate3d(0, ${exitY.toFixed(2)}px, 0)`;
        summit.exitWrap.style.visibility = vis > 0.001 ? "visible" : "hidden";
      }

      // Phase 03 — Scroll-triggered PageFlip album entrance, Spread 1 -> Spread 2 (Platinum), and exit
      const prevAlbum = albumStateRef.current;
      let nextAlbumVisible = prevAlbum.visible;
      if (p < config.album.resetBelow || p >= config.album.fadeOutEnd) {
        nextAlbumVisible = false;
      } else if (p >= config.album.triggerAt && p < config.album.fadeOutEnd) {
        nextAlbumVisible = true;
      }
      if (nextAlbumVisible !== prevAlbum.visible) {
        prevAlbum.visible = nextAlbumVisible;
        setAlbumVisible(nextAlbumVisible);
      }

      let nextStage: AlbumTargetStage = prevAlbum.stage;
      if (p >= config.album.spread2At) {
        nextStage = "spread2";
      } else if (nextStage === "spread2" && p < config.album.spread1Below) {
        nextStage = p >= config.album.openAt ? "spread1" : "cover";
      } else if (nextStage === "cover" && p >= config.album.openAt) {
        nextStage = "spread1";
      } else if (nextStage === "spread1" && p < config.album.closeBelow) {
        nextStage = "cover";
      }
      if (nextStage !== prevAlbum.stage) {
        prevAlbum.stage = nextStage;
        setAlbumStage(nextStage);
      }

      const albumFadeOut = smoothstep(
        rangeProgress(p, config.album.fadeOutStart, config.album.fadeOutEnd)
      );
      const albumRoot = albumHandleRef.current?.root;
      if (albumRoot) {
        const albumExitScale = 1 - albumFadeOut * 0.09;
        const albumExitY = -18 * albumFadeOut;
        albumRoot.style.opacity = nextAlbumVisible
          ? albumFadeOut > 0.001
            ? (1 - albumFadeOut).toFixed(4)
            : ""
          : "0";
        albumRoot.style.transform = `translate3d(0, ${albumExitY.toFixed(2)}px, 0) scale(${albumExitScale.toFixed(4)})`;
        albumRoot.style.pointerEvents =
          nextAlbumVisible && albumFadeOut < 0.4 ? "auto" : "none";
      }

      // Phase 04 — 3D Platinum Ticket lifts out of the album, grows to fill the screen, then cleanly unmounts
      const nextWarm =
        p >= config.ticket.warmAt && p < config.ticket.fadeOutEnd;
      if (nextWarm !== prevAlbum.ticketWarm) {
        prevAlbum.ticketWarm = nextWarm;
        setTicketActive(nextWarm);
      }

      const nextLifted =
        p >= config.ticket.liftStart && p < config.ticket.fadeOutEnd;
      if (nextLifted !== prevAlbum.lifted) {
        if (nextLifted && !prevAlbum.lifted) {
          takeoffOriginRef.current =
            albumHandleRef.current?.measurePlatinumOrigin() ?? null;
        }
        prevAlbum.lifted = nextLifted;
        setPlatinumLifted(nextLifted);
      }

      let nextCaption = prevAlbum.ticketCaption;
      if (!nextLifted) {
        nextCaption = false;
      } else if (!nextCaption && p >= config.ticket.captionTriggerAt) {
        nextCaption = true;
      } else if (nextCaption && p < config.ticket.captionResetBelow) {
        nextCaption = false;
      }
      if (nextCaption !== prevAlbum.ticketCaption) {
        prevAlbum.ticketCaption = nextCaption;
        setTicketCaptionVisible(nextCaption);
      }

      const ticketHandle = ticketHandleRef.current;
      if (ticketHandle) {
        const liftT = smoothstep(
          rangeProgress(p, config.ticket.liftStart, config.ticket.heroEnd)
        );
        const ticketFadeOut = smoothstep(
          rangeProgress(p, config.ticket.fadeOutStart, config.ticket.fadeOutEnd)
        );
        ticketHandle.setProgress(liftT, ticketFadeOut, takeoffOriginRef.current);
        if (ticketHandle.root) {
          const visibleAlpha = nextLifted ? 1 - ticketFadeOut : 0;
          ticketHandle.root.style.opacity = visibleAlpha.toFixed(4);
        }
      }

      // Phase 05 — The Threshold: Return to dark -> warm center seam -> doors & approach -> statements & action
      const prevThr = thresholdStateRef.current;
      const nextThrVisible = p >= config.threshold.visibleAt;
      if (nextThrVisible !== prevThr.visible) {
        prevThr.visible = nextThrVisible;
        setThresholdVisible(nextThrVisible);
      }

      let nextStatement: ThresholdStatementStage = prevThr.statement;
      if (p >= config.threshold.secondLineTriggerAt) {
        nextStatement = "second";
      } else if (
        prevThr.statement === "second" &&
        p < config.threshold.secondLineResetBelow
      ) {
        nextStatement =
          p >= config.threshold.firstLineTriggerAt ? "first" : "idle";
      } else if (
        prevThr.statement === "first" &&
        p >= config.threshold.firstLineExitAt
      ) {
        nextStatement = "idle";
      } else if (
        prevThr.statement === "idle" &&
        p >= config.threshold.firstLineTriggerAt &&
        p < config.threshold.firstLineExitAt
      ) {
        nextStatement = "first";
      } else if (
        prevThr.statement === "first" &&
        p < config.threshold.firstLineResetBelow
      ) {
        nextStatement = "idle";
      }
      if (nextStatement !== prevThr.statement) {
        prevThr.statement = nextStatement;
        setThresholdStatement(nextStatement);
      }

      let nextAction = prevThr.action;
      if (!nextAction && p >= config.threshold.actionTriggerAt) {
        nextAction = true;
      } else if (nextAction && p < config.threshold.actionResetBelow) {
        nextAction = false;
      }
      if (nextAction !== prevThr.action) {
        prevThr.action = nextAction;
        setThresholdActionReady(nextAction);
      }

      const thr = thresholdHandleRef.current;
      if (thr.root) {
        thr.root.style.visibility = nextThrVisible ? "visible" : "hidden";
      }
      if (thr.seamLight) {
        const seamT = smoothstep(
          rangeProgress(p, config.threshold.seamStart, config.threshold.seamEnd)
        );
        const doorReveal = smoothstep(
          rangeProgress(p, config.threshold.doorStart, config.threshold.doorFull)
        );
        // Brighten cleanly before doors materialize, then blend smoothly with the real door seam
        const seamAlpha = seamT * (0.92 - doorReveal * 0.42);
        thr.seamLight.style.opacity = seamAlpha.toFixed(4);
      }
      if (thr.localGlow) {
        const glowT = smoothstep(
          rangeProgress(
            p,
            config.threshold.doorStart,
            config.threshold.approachEnd
          )
        );
        thr.localGlow.style.opacity = (glowT * 0.85).toFixed(4);
        thr.localGlow.style.transform = `translate3d(-50%, -50%, 0) scale(${(0.55 + glowT * 0.55).toFixed(3)})`;
      }
      if (thr.image) {
        const doorT = smoothstep(
          rangeProgress(p, config.threshold.doorStart, config.threshold.doorFull)
        );
        const approachT = smoothstep(
          rangeProgress(
            p,
            config.threshold.approachStart,
            config.threshold.approachEnd
          )
        );
        const brightness = 0.04 + doorT * 0.86 + approachT * 0.08;
        const contrast = 1.48 - doorT * 0.42;
        const saturate = 0.42 + doorT * 0.52;
        thr.image.style.opacity = doorT.toFixed(4);
        thr.image.style.filter = `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) sepia(0.14) saturate(${saturate.toFixed(3)})`;
      }
      if (thr.architecture) {
        const approachT = smoothstep(
          rangeProgress(
            p,
            config.threshold.approachStart,
            config.threshold.approachEnd
          )
        );
        const scale = 0.9 + approachT * 0.13;
        const driftY = (1 - approachT) * 14;
        thr.architecture.style.transform = `translate3d(0, ${driftY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      }
    };

    if (reducedMotion) {
      if (arrowRef.current) arrowRef.current.style.opacity = "0";
      return;
    }

    let rafId = 0;

    const updateFromScroll = () => {
      rafId = 0;
      const rect = track.getBoundingClientRect();
      const scrollable = Math.max(1, track.offsetHeight - window.innerHeight);
      const scrolled = -rect.top;
      applyProgress(scrolled / scrollable);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateFromScroll);
      }
    };

    updateFromScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [config]);

  return (
    <section
      ref={trackRef}
      className="revelation-track"
      style={{ height: `${config.trackHeightSvh}svh` }}
      aria-label="Masquerade opening narrative"
    >
      <div className="revelation-sticky">
        <div className="revelation-grain" aria-hidden="true" />

        {/* Phase 01 — Scene 01: Silence and a single downward arrow */}
        <div ref={arrowRef} className="revelation-arrow" aria-hidden="true">
          <svg
            width="18"
            height="42"
            viewBox="0 0 18 42"
            fill="none"
            className="revelation-arrow-svg"
          >
            <line
              x1="9"
              y1="1"
              x2="9"
              y2="39"
              stroke="currentColor"
              strokeWidth="1"
            />
            <polyline
              points="3,33 9,40 15,33"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span className="sr-only">Scroll down to enter Masquerade.</span>

        {/* Phase 01 — Scene 02–04: Mask emerges, then headline */}
        <div className="revelation-stage-center">
          <MaskStageAsset
            onRefsReady={(handles) => {
              maskHandlesRef.current = handles;
            }}
          />

          <h1 ref={headlineRef} className="revelation-headline">
            {headline}
          </h1>
        </div>

        {/* Interlude + Phase 02 — "You must remember" above Stellar Summit 2026 */}
        <SummitMemoryLayer
          rememberText={rememberText}
          onRefsReady={(handles) => {
            summitHandlesRef.current = handles;
          }}
        />

        {/* Phase 03 — Stellar Summit 2026 Builder Sticker Album (PageFlip) */}
        <AlbumBookStage
          visible={albumVisible}
          targetStage={albumStage}
          platinumLifted={platinumLifted}
          onRefsReady={(handles) => {
            albumHandleRef.current = handles;
          }}
        />

        {/* Phase 04 — 3D WebGL Platinum Ticket Breakout (mounted only while active in range) */}
        {ticketActive && (
          <PlatinumTicketStage
            active={platinumLifted}
            captionVisible={ticketCaptionVisible}
            onHandleReady={(handle) => {
              ticketHandleRef.current = handle;
              const p = lastProgressRef.current;
              const liftT = smoothstep(
                rangeProgress(p, config.ticket.liftStart, config.ticket.heroEnd)
              );
              const ticketFadeOut = smoothstep(
                rangeProgress(
                  p,
                  config.ticket.fadeOutStart,
                  config.ticket.fadeOutEnd
                )
              );
              handle.setProgress(liftT, ticketFadeOut, takeoffOriginRef.current);
              if (handle.root) {
                const visibleAlpha =
                  p >= config.ticket.liftStart && p < config.ticket.fadeOutEnd
                    ? 1 - ticketFadeOut
                    : 0;
                handle.root.style.opacity = visibleAlpha.toFixed(4);
              }
            }}
          />
        )}
        {/* Phase 05 — The Threshold: Monumental Closed Doors & First Intentional Interaction */}
        <ThresholdDoorStage
          visible={thresholdVisible}
          statementStage={thresholdStatement}
          actionReady={thresholdActionReady}
          onRefsReady={(handles) => {
            thresholdHandleRef.current = handles;
          }}
        />
      </div>
    </section>
  );
}
