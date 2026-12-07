interface SummitArrowProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Diagonal north-east arrow motif inspired by the Stellar Summit 2026 identity.
 */
export function SummitArrow({
  size = 18,
  strokeWidth = 1.6,
  className,
}: SummitArrowProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M4 20L19.5 4.5"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="butt"
      />
      <path
        d="M7 3.5H20.5V17"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/**
 * Stepped ascending zig-zag arrow motif from the Stellar Summit 2026 album cover.
 */
export function SummitClimbArrow({
  width = 124,
  height = 56,
  strokeWidth = 4.6,
  className,
}: {
  width?: number;
  height?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 124 56"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        className="summit-climb-shaft"
        pathLength={100}
        d="M6 50L44 24L68 42L113 7"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />
      <path
        className="summit-climb-head"
        pathLength={100}
        d="M92 6H114V28"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

