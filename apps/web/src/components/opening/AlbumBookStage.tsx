"use client";

import { useEffect, useRef, useState } from "react";
import type { PageFlip } from "page-flip";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SummitArrow, SummitClimbArrow } from "./SummitArrow";
import type { TicketTakeoffRect } from "./PlatinumTicketStage";

export type AlbumTargetStage = "cover" | "spread1" | "spread2";

export interface AlbumBookHandle {
  root: HTMLDivElement | null;
  measurePlatinumOrigin: () => TicketTakeoffRect | null;
}

interface AlbumBookStageProps {
  visible: boolean;
  targetStage: AlbumTargetStage;
  platinumLifted: boolean;
  onRefsReady?: (handles: AlbumBookHandle) => void;
}

const DAY_CARDS = ["01", "02", "03", "04", "05", "06", "07", "08"] as const;

function NearxMark({ width = 22 }: { width?: number }) {
  return (
    <svg
      width={width}
      height={Math.round(width * 0.65)}
      viewBox="0 0 28 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 14V4L12.5 13.5L25 3.5V14.5L15.5 5L3 14Z"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StellarMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 20" fill="none" aria-hidden="true">
      <circle cx="12" cy="10" r="5.5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M3 13.2L21 4.2M3 15.8L21 6.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PartnerLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={
        compact
          ? "album-partner-lockup album-partner-lockup-compact"
          : "album-partner-lockup"
      }
    >
      <span className="album-brand-mark">
        <NearxMark width={compact ? 16 : 22} />
        <span className="album-brand-nearx">nearx</span>
      </span>
      <span className="album-partner-sep" aria-hidden="true" />
      <span className="album-brand-mark">
        <StellarMark size={compact ? 16 : 20} />
        <span className="album-brand-stellar">Stellar</span>
      </span>
    </div>
  );
}

function CornerFolio({ number }: { number: string }) {
  return (
    <div className="album-corner-folio mono">
      <span>{number}</span>
      <svg width="42" height="22" viewBox="0 0 42 22" fill="none" aria-hidden="true">
        <path d="M2 18H38V4" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="38" cy="4" r="2.2" fill="currentColor" />
      </svg>
    </div>
  );
}

function ChevronDivider() {
  return (
    <div className="album-chevron-divider" aria-hidden="true">
      <span className="album-chevron-line" />
      <svg width="12" height="8" viewBox="0 0 12 8" fill="none">
        <path
          d="M2 2L6 6L10 2"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="square"
        />
      </svg>
      <span className="album-chevron-line" />
    </div>
  );
}

function LaurelWreath({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      className={flip ? "album-laurel album-laurel-right" : "album-laurel"}
      width="32"
      height="48"
      viewBox="0 0 32 48"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M24 42C12 36 8 23 11 8"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {[10, 17, 24, 31, 37].map((y, idx) => (
        <ellipse
          key={y}
          cx={12 + idx * 1.4}
          cy={y}
          rx="4.2"
          ry="2"
          transform={`rotate(${-38 + idx * 8} ${12 + idx * 1.4} ${y})`}
          fill="currentColor"
          opacity="0.88"
        />
      ))}
    </svg>
  );
}

export function AlbumBookStage({
  visible,
  targetStage,
  platinumLifted,
  onRefsReady,
}: AlbumBookStageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const templatesRef = useRef<HTMLDivElement | null>(null);
  const flipRef = useRef<PageFlip | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const dirtyFramesRef = useRef(6);
  const [pageIndex, setPageIndex] = useState(0);
  const [totalPages, setTotalPages] = useState(6);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (visible) {
      dirtyFramesRef.current = Math.max(dirtyFramesRef.current, 6);
    }
  }, [visible, pageIndex]);

  useEffect(() => {
    if (onRefsReady) {
      onRefsReady({
        root: rootRef.current,
        measurePlatinumOrigin: () => {
          const mount = mountRef.current;
          if (!mount) return null;
          const card = Array.from(
            mount.querySelectorAll<HTMLElement>(
              ".stf__item.album-page-spread2-right .album-platinum-card"
            )
          ).find((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });
          if (!card) return null;
          const rect = card.getBoundingClientRect();
          return {
            centerX: rect.left + rect.width / 2,
            centerY: rect.top + rect.height / 2,
            width: rect.width,
            height: rect.height,
          };
        },
      });
    }
  }, [onRefsReady]);

  useEffect(() => {
    const mount = mountRef.current;
    const templates = templatesRef.current;
    if (!mount || !templates) return;

    let cancelled = false;
    let instance: PageFlip | null = null;
    const host = document.createElement("div");
    host.className = "album-flip-host";
    mount.appendChild(host);

    // Delegate interactive Platinum Foil pointer tracking onto cloned StPageFlip nodes
    const onPointerMove = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      const card = target?.closest?.(".album-platinum-card") as HTMLElement | null;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((ev.clientX - rect.left) / rect.width) * 100;
      const y = ((ev.clientY - rect.top) / rect.height) * 100;
      const rx = ((y - 50) / 50) * -8;
      const ry = ((x - 50) / 50) * 10;
      card.style.setProperty("--foil-x", `${x.toFixed(1)}%`);
      card.style.setProperty("--foil-y", `${y.toFixed(1)}%`);
      card.style.setProperty("--foil-rx", `${rx.toFixed(2)}deg`);
      card.style.setProperty("--foil-ry", `${ry.toFixed(2)}deg`);
      card.dataset.hovered = "true";
    };

    const resetFoilCards = () => {
      host.querySelectorAll<HTMLElement>(".album-platinum-card").forEach((c) => {
        c.dataset.hovered = "false";
        c.style.removeProperty("--foil-rx");
        c.style.removeProperty("--foil-ry");
      });
    };

    const onPointerOut = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      const card = target?.closest?.(".album-platinum-card") as HTMLElement | null;
      const related = ev.relatedTarget as HTMLElement | null;
      if (!card || (related && card.contains(related))) return;
      card.dataset.hovered = "false";
      card.style.removeProperty("--foil-rx");
      card.style.removeProperty("--foil-ry");
    };

    const markDirty = (frames = 8) => {
      dirtyFramesRef.current = Math.max(dirtyFramesRef.current, frames);
    };

    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointermove", () => markDirty(4), { passive: true });
    host.addEventListener("pointerdown", () => markDirty(12), { passive: true });
    host.addEventListener("pointerout", onPointerOut);
    host.addEventListener("pointerleave", resetFoilCards);

    let stopRenderPatch: (() => void) | null = null;

    const init = async () => {
      const { PageFlip: PageFlipCtor } = await import("page-flip");
      if (cancelled) return;

      const clonedPages = Array.from(templates.children).map((child) =>
        child.cloneNode(true)
      ) as HTMLElement[];

      instance = new PageFlipCtor(host, {
        width: 410,
        height: 540,
        size: "stretch",
        minWidth: 240,
        maxWidth: 460,
        minHeight: 320,
        maxHeight: 610,
        drawShadow: true,
        maxShadowOpacity: 0.55,
        flippingTime: 900,
        usePortrait: true,
        showCover: true,
        autoSize: true,
        mobileScrollSupport: true,
        showPageCorners: true,
        swipeDistance: 24,
      });

      instance.on("init", (ev) => {
        if (cancelled) return;
        const data = ev.data as { page?: number } | null;
        setPageIndex(typeof data?.page === "number" ? data.page : 0);
        setTotalPages(instance?.getPageCount() ?? 6);
        setReady(true);
        markDirty(12);
      });

      instance.on("flip", (ev) => {
        if (cancelled) return;
        markDirty(10);
        if (typeof ev.data === "number") {
          setPageIndex(ev.data);
        }
      });

      instance.on("changeState", () => markDirty(6));
      instance.on("changeOrientation", () => markDirty(8));

      instance.loadFromHTML(clonedPages);
      flipRef.current = instance;

      // StPageFlip runs an uncancellable internal rAF calling style.cssText 60fps forever.
      // Gate it so it only touches the DOM while visible AND actively flipping/folding.
      const internal = instance as unknown as {
        getRender?: () => {
          render?: (t: number) => void;
          animation?: unknown;
        };
        getState?: () => string;
      };
      const renderCtrl = internal.getRender?.();
      if (renderCtrl && typeof renderCtrl.render === "function") {
        const origRender = renderCtrl.render.bind(renderCtrl);
        let unmounted = false;
        renderCtrl.render = (timer: number) => {
          if (unmounted || !visibleRef.current) return;
          const isAnimating = renderCtrl.animation !== null;
          const isInteracting = internal.getState?.() !== "read";
          if (isAnimating || isInteracting || dirtyFramesRef.current > 0) {
            if (dirtyFramesRef.current > 0) dirtyFramesRef.current--;
            origRender(timer);
          }
        };
        stopRenderPatch = () => {
          unmounted = true;
          renderCtrl.render = () => {};
        };
      }
    };

    const onWindowResize = () => markDirty(8);
    window.addEventListener("resize", onWindowResize, { passive: true });

    init();

    return () => {
      cancelled = true;
      flipRef.current = null;
      stopRenderPatch?.();
      window.removeEventListener("resize", onWindowResize);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerout", onPointerOut);
      host.removeEventListener("pointerleave", resetFoilCards);
      if (instance) {
        instance.destroy();
      } else {
        host.remove();
      }
    };
  }, []);

  // Automatically drive Cover -> Spread 01-02 -> Spread 03-04 (Platinum Ticket) as scroll progresses
  useEffect(() => {
    const flip = flipRef.current;
    if (!flip || !ready) return;

    const current = flip.getCurrentPageIndex();
    if (targetStage === "cover" && current > 0) {
      dirtyFramesRef.current = 12;
      flip.flip(0, "top");
    } else if (targetStage === "spread1") {
      if (current === 0) {
        dirtyFramesRef.current = 12;
        flip.flipNext("top");
      } else if (current >= 3) {
        dirtyFramesRef.current = 12;
        flip.flip(1, "top");
      }
    } else if (targetStage === "spread2" && current < 3) {
      dirtyFramesRef.current = 12;
      flip.flip(3, "top");
    }
  }, [targetStage, ready]);

  const pageLabel =
    pageIndex === 0
      ? "Cover"
      : pageIndex >= totalPages - 1
        ? "Back cover"
        : `Spread ${String(pageIndex).padStart(2, "0")}–${String(
            Math.min(totalPages - 2, pageIndex + 1)
          ).padStart(2, "0")}`;

  return (
    <div
      ref={rootRef}
      data-visible={visible ? "true" : "false"}
      data-lifted={platinumLifted ? "true" : "false"}
      className="album-stage-layer"
    >
      <div className="album-stage-shell">
        <div
          ref={mountRef}
          data-closed={pageIndex === 0 ? "true" : "false"}
          className="album-flip-mount"
        />

        <div className="album-controls" aria-label="Album navigation">
          <button
            type="button"
            className="album-nav-btn"
            onClick={() => flipRef.current?.flipPrev("top")}
            disabled={pageIndex === 0}
            aria-label="Previous spread"
          >
            <ChevronLeft size={16} />
            <span>Prev</span>
          </button>

          <span className="album-page-readout mono">{pageLabel}</span>

          <button
            type="button"
            className="album-nav-btn"
            onClick={() => flipRef.current?.flipNext("top")}
            disabled={pageIndex >= totalPages - 1}
            aria-label="Next spread"
          >
            <span>Next</span>
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Off-screen source templates cloned into StPageFlip */}
      <div ref={templatesRef} hidden aria-hidden="true">
        {/* Page 0 — Hard Front Cover */}
        <article className="album-page album-page-cover" data-density="hard">
          <div className="album-cover-frame">
            <div className="album-cover-meta mono">
              <span>STELLAR SUMMIT 2026</span>
              <span className="album-cover-rule" />
            </div>

            <div className="album-cover-lockup">
              <span className="album-cover-stellar">STELLAR</span>
              <span className="album-cover-arrow">
                <SummitArrow size={26} strokeWidth={2.8} />
              </span>
              <div className="album-cover-summit">SUMMIT</div>
              <div className="album-cover-bottom">
                <span className="album-cover-climb">
                  <SummitClimbArrow width={84} height={38} strokeWidth={4.5} />
                </span>
                <span className="album-cover-year">2026</span>
              </div>
            </div>

            <div className="album-cover-footer">
              <span className="album-cover-rule" />
              <span className="album-cover-sub mono">BUILDER STICKER ALBUM</span>
            </div>
          </div>
        </article>

        {/* Page 1 — Spread 01 Left: Tunnel Portal + nearx | Stellar */}
        <article className="album-page album-page-spread album-page-spread-left">
          <div className="album-spread-inner album-spread-left-inner">
            <svg
              className="album-dot-matrix"
              width="48"
              height="60"
              viewBox="0 0 48 60"
              fill="none"
              aria-hidden="true"
            >
              {[0, 12, 24, 36, 48].map((y) =>
                [4, 16, 28, 40].map((x) => (
                  <circle
                    key={`${x}-${y}`}
                    cx={x}
                    cy={y + 4}
                    r="1.15"
                    fill="currentColor"
                    opacity={0.75 - y / 90}
                  />
                ))
              )}
            </svg>

            <PartnerLockup />
          </div>
        </article>

        {/* Page 2 — Spread 01 Right: Welcome To The Field + 01 */}
        <article className="album-page album-page-spread album-page-spread-right">
          <div className="album-spread-inner album-spread-right-inner">
            <svg
              className="album-reticle-mark"
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M6 2H2V6M14 2H18V6M2 14V18H6M18 14V18H14"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="square"
              />
            </svg>

            <div className="album-field-copy">
              <p className="album-field-welcome">WELCOME</p>
              <p className="album-field-title">TO THE FIELD.</p>

              <span className="album-field-arrow">
                <SummitArrow size={26} strokeWidth={3.2} />
              </span>

              <p className="album-field-sub">
                <span>THE OFFICIAL COLLECTION</span>
                <span>
                  OF <mark className="album-field-highlight">BUILDERS</mark>
                </span>
                <span>BUILDING WHAT&apos;S NEXT.</span>
              </p>

              <span className="album-field-bar" aria-hidden="true" />
            </div>

            <CornerFolio number="01" />
          </div>
        </article>

        {/* Page 3 — Spread 02 Left (Folio 02): The Future Takes The Field */}
        <article className="album-page album-page-spread2 album-page-spread2-left">
          <div className="album-spread-inner album-spread2-left-inner">
            <div className="album-future-header">
              <ChevronDivider />
              <h2 className="album-future-title">
                <span>THE FUTURE</span>
                <span className="album-future-accent">TAKES THE FIELD.</span>
              </h2>
              <ChevronDivider />
            </div>

            <div className="album-mark-plaque">
              <div className="album-mark-plaque-inner">
                <span className="album-mark-city">SÃO PAULO</span>
                <div className="album-mark-lockup">
                  <div className="album-mark-top">
                    <span className="album-mark-stellar">STELLAR</span>
                    <span className="album-mark-arrow">
                      <SummitArrow size={17} strokeWidth={2.8} />
                    </span>
                  </div>
                  <div className="album-mark-summit">SUMMIT</div>
                  <div className="album-mark-bottom">
                    <span className="album-mark-climb">
                      <SummitClimbArrow width={48} height={22} strokeWidth={4.6} />
                    </span>
                    <span className="album-mark-year">2026</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="album-future-narrative">
              <ChevronDivider />
              <p className="album-future-copy">
                This is the mark of the movement. Every builder stepping into{" "}
                <strong className="album-future-em">Stellar Summit</strong> brings
                ideas to life, turns momentum into action, and helps build what
                comes next.
              </p>
            </div>

            <PartnerLockup compact />
            <CornerFolio number="02" />
          </div>
        </article>

        {/* Page 4 — Spread 02 Right (Folio 03): Build Today + Foil Platinum + Day 01-08 */}
        <article className="album-page album-page-spread2 album-page-spread2-right">
          <div className="album-spread-inner album-spread2-right-inner">
            <div className="album-earn-header">
              <h2 className="album-earn-title">
                <span>BUILD TODAY.</span>
                <span className="album-future-accent">EARN TOMORROW.</span>
              </h2>
            </div>

            {/* 4 Collectible Showcase Cards */}
            <div className="album-quest-row">
              <div className="album-quest-slot">
                <div className="album-quest-card album-quest-office">
                  <NearxMark width={16} />
                  <span className="album-quest-grid-lines" aria-hidden="true" />
                </div>
                <span className="album-quest-label">NEARX OFFICE</span>
              </div>

              <div className="album-quest-slot">
                <div className="album-quest-card album-quest-cup">
                  <span className="album-quest-cup-title">STELLAR CUP</span>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M7 5H17V10C17 12.8 14.8 15 12 15C9.2 15 7 12.8 7 10V5ZM9 18H15M12 15V18"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <span className="album-quest-label">CUP</span>
              </div>

              <div className="album-quest-slot">
                <div className="album-quest-card album-quest-challenge">
                  <svg width="26" height="28" viewBox="0 0 26 28" fill="none" aria-hidden="true">
                    <path
                      d="M13 3L22 7V14C22 19.5 18 23.5 13 25C8 23.5 4 19.5 4 14V7L13 3Z"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    <circle cx="13" cy="13" r="4" stroke="currentColor" strokeWidth="1.4" />
                  </svg>
                </div>
                <span className="album-quest-label">CHALLENGE</span>
              </div>

              <div className="album-quest-slot">
                <div className="album-quest-card album-quest-team">
                  <NearxMark width={16} />
                  <svg width="34" height="20" viewBox="0 0 34 20" fill="none" aria-hidden="true">
                    <circle cx="9" cy="6" r="3" fill="currentColor" opacity="0.7" />
                    <circle cx="17" cy="5" r="3.4" fill="currentColor" />
                    <circle cx="25" cy="6" r="3" fill="currentColor" opacity="0.7" />
                    <path
                      d="M5 18C5 14.5 7 12.5 9 12.5M12 18C12 13.8 14.2 11.5 17 11.5C19.8 11.5 22 13.8 22 18M25 12.5C27 12.5 29 14.5 29 18"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <span className="album-quest-label">NEARX TEAM</span>
              </div>
            </div>

            {/* Achievement Triad with Interactive Foil Platinum Sticker */}
            <div className="album-achievements">
              <div className="album-gold-hex">
                <StellarMark size={16} />
                <span className="album-badge-tier">GOLD</span>
                <span className="album-badge-sub">ACHIEVEMENT</span>
              </div>

              <div className="album-platinum-row">
                <LaurelWreath />

                <div className="album-platinum-frame">
                  <div className="album-platinum-card" data-hovered="false">
                    <div className="album-platinum-glint" aria-hidden="true" />
                    <div className="album-platinum-foil-prism" aria-hidden="true" />
                    <div className="album-platinum-content">
                      <StellarMark size={20} />
                      <div className="album-platinum-text">
                        <span className="album-platinum-title">PLATINUM</span>
                        <span className="album-platinum-sub">
                          ACHIEVEMENT · FOIL
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <LaurelWreath flip />
              </div>

              <div className="album-silver-coin">
                <StellarMark size={15} />
                <span className="album-silver-title">SILVER</span>
              </div>
            </div>

            {/* 8 Day Check-In Stickers */}
            <div className="album-days-grid">
              {DAY_CARDS.map((day) => (
                <div key={day} className="album-day-slot">
                  <div className="album-day-tile">
                    <div className="album-day-top">
                      <NearxMark width={10} />
                      <SummitArrow size={8} strokeWidth={2.5} />
                    </div>
                    <div className="album-day-center">
                      <span className="album-day-word">DAY</span>
                      <span className="album-day-num">{day}</span>
                    </div>
                    <div className="album-day-bottom">
                      <SummitClimbArrow width={16} height={8} strokeWidth={4.5} />
                    </div>
                  </div>
                  <span className="album-day-caption">DAY {day}</span>
                </div>
              ))}
            </div>

            <div className="album-earn-footer">
              <p className="album-legacy-line">
                COLLECT THE WINS. BUILD THE LEGACY.
              </p>
              <PartnerLockup compact />
            </div>

            <CornerFolio number="03" />
          </div>
        </article>

        {/* Page 5 — Hard Back Cover */}
        <article className="album-page album-page-cover" data-density="hard">
          <div className="album-cover-frame album-back-frame">
            <span className="mono album-cover-sub">MASQUERADE · ARCHIVE</span>
            <span className="album-cover-arrow">
              <SummitArrow size={28} strokeWidth={2.6} />
            </span>
          </div>
        </article>
      </div>
    </div>
  );
}
