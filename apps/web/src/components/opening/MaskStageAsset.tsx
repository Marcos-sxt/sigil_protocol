"use client";

import { forwardRef } from "react";

export interface MaskStageHandle {
  root: HTMLDivElement | null;
  image: HTMLImageElement | null;
  keyLight: HTMLDivElement | null;
}

interface MaskStageAssetProps {
  /**
   * Isolated visual stage for the Venetian mask.
   * Currently backed by the static photographic plate `/images/masquerade-mask.jpg`
   * with direct DOM style hooks so a future Three.js / R3F GLB canvas can
   * replace this component without changing the scroll choreography.
   */
  src?: string;
  alt?: string;
  onRefsReady?: (handles: MaskStageHandle) => void;
}

export const MaskStageAsset = forwardRef<HTMLDivElement, MaskStageAssetProps>(
  function MaskStageAsset(
    {
      src = "/images/masquerade-mask.jpg",
      alt = "Venetian obsidian and antique gold masquerade mask emerging from darkness",
      onRefsReady,
    },
    _ref
  ) {
    let rootNode: HTMLDivElement | null = null;
    let imageNode: HTMLImageElement | null = null;
    let lightNode: HTMLDivElement | null = null;

    const emitRefs = () => {
      if (onRefsReady) {
        onRefsReady({
          root: rootNode,
          image: imageNode,
          keyLight: lightNode,
        });
      }
    };

    return (
      <div
        className="revelation-mask-stage"
        ref={(el) => {
          rootNode = el;
          emitRefs();
        }}
      >
        <div className="revelation-mask-frame">
          <img
            ref={(el) => {
              imageNode = el;
              emitRefs();
            }}
            src={src}
            alt={alt}
            width={1024}
            height={1024}
            fetchPriority="high"
            className="revelation-mask-img"
          />
          <div
            ref={(el) => {
              lightNode = el;
              emitRefs();
            }}
            className="revelation-keylight"
            aria-hidden="true"
          />
          <div className="revelation-vignette" aria-hidden="true" />
        </div>
      </div>
    );
  }
);

