import type { DemoPersona } from "@/lib/zk/crypto";

interface MaskEmblemProps {
  personaId: DemoPersona["id"];
  active?: boolean;
}

export function MaskEmblem({ personaId, active = false }: MaskEmblemProps) {
  const stroke = active ? "var(--color-accent)" : "var(--color-ink-2)";
  const accent = personaId === "carol" ? "var(--color-seal-edge)" : stroke;

  return (
    <svg
      width="34"
      height="20"
      viewBox="0 0 34 20"
      fill="none"
      className="mask-emblem"
      aria-hidden="true"
    >
      {/* Classic Venetian domino base contour */}
      <path
        d="M2.5 9.5C3.5 5.2 7.4 3.5 11.4 4.2C14.1 4.7 15.8 6.4 17 6.4C18.2 6.4 19.9 4.7 22.6 4.2C26.6 3.5 30.5 5.2 31.5 9.5C32 11.7 30.6 14.8 27.6 15.6C24.2 16.5 21 15 18.8 13.6C17.8 13 17.4 13 17 13C16.6 13 16.2 13 15.2 13.6C13 15 9.8 16.5 6.4 15.6C3.4 14.8 2 11.7 2.5 9.5Z"
        stroke={accent}
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      {/* Eye openings */}
      <ellipse cx="10.8" cy="10.1" rx="3.1" ry="1.8" stroke={stroke} strokeWidth="1" />
      <ellipse cx="23.2" cy="10.1" rx="3.1" ry="1.8" stroke={stroke} strokeWidth="1" />

      {/* Persona-distinct filigree detail */}
      {personaId === "alice" && (
        <path
          d="M17 2.2V6.3M14.5 4.2L17 2.2L19.5 4.2"
          stroke={stroke}
          strokeWidth="1"
          strokeLinecap="round"
        />
      )}
      {personaId === "bob" && (
        <path
          d="M17 1.6V6M12.5 3.6L14.5 5.3M21.5 3.6L19.5 5.3"
          stroke={stroke}
          strokeWidth="1"
          strokeLinecap="round"
        />
      )}
      {personaId === "carol" && (
        <path
          d="M5.5 6.2C7.2 4.8 9.2 4.8 11.2 5.4M28.5 6.2C26.8 4.8 24.8 4.8 22.8 5.4"
          stroke="var(--color-seal-edge)"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      )}
      {personaId === "impostor" && (
        <path
          d="M18.6 3.5L15.4 16.5"
          stroke="var(--color-danger)"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

