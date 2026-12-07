import type { ChamberStatus, ClaimSubmissionResult } from "@/lib/stellar/soroban";
import type { DemoPersona } from "./crypto";

export type FlowStage =
  | "idle"
  | "preparing"
  | "proving"
  | "funding"
  | "submitting"
  | "confirming"
  | "witness-rejected"
  | "verdict";

export type ChamberAvailability =
  | "checking"
  | "unavailable"
  | "restricted"
  | "already-entered"
  | "available";

export function deriveChamberAvailability(params: {
  rpcLoading: boolean;
  liveChamber?: ChamberStatus;
  nullifierUsed?: boolean | null;
  checkingNullifiers?: boolean;
}): ChamberAvailability {
  const { rpcLoading, liveChamber, nullifierUsed, checkingNullifiers } = params;
  if (!liveChamber) {
    return rpcLoading ? "checking" : "unavailable";
  }
  if (!liveChamber.enabled) {
    return "restricted";
  }
  if (nullifierUsed === true) {
    return "already-entered";
  }
  if (checkingNullifiers && nullifierUsed == null) {
    return "checking";
  }
  return "available";
}

export function chamberAvailabilityLabel(status: ChamberAvailability): string {
  switch (status) {
    case "checking":
      return "Checking…";
    case "unavailable":
      return "Unavailable";
    case "restricted":
      return "Restricted";
    case "already-entered":
      return "Already entered";
    case "available":
      return "Available";
  }
}

/**
 * Only a confirmed live transaction returning accepted=true with an on-chain
 * txHash and consumed nullifier unlocks the threshold doors. Local proofs, RPC
 * simulations, and rejected transactions keep the doors closed.
 */
export function canUnlockAdmissionDoors(
  result: ClaimSubmissionResult | null | undefined
): boolean {
  if (!result) return false;
  return (
    result.mode === "live" &&
    result.accepted === true &&
    Boolean(result.txHash) &&
    result.nullifierUsedAfter === true
  );
}

export function classifyWitnessFailure(persona: DemoPersona, rawError: string): {
  headline: string;
  detail: string;
} {
  if (!persona.allowlistSourceKey) {
    return {
      headline: "Eligibility requirements not satisfied.",
      detail:
        "This mask is not on the private guest list; rejected locally during circuit witness generation.",
    };
  }
  if (!persona.nftSourceKey) {
    return {
      headline: "Eligibility requirements not satisfied.",
      detail:
        "No qualifying Platinum credential exists for this mask at the snapshot ledger; rejected locally by circuit constraints.",
    };
  }
  if (persona.expectedOutcome === "invalid-witness") {
    return {
      headline: "Eligibility requirements not satisfied.",
      detail:
        "Single-identity binding rejected mismatched guest-list and Platinum credentials locally before proof creation.",
    };
  }
  return {
    headline: "Eligibility requirements not satisfied.",
    detail: rawError || "Local circuit constraints rejected this witness before proof creation.",
  };
}

export function formatVerdictOutcome(result: ClaimSubmissionResult): {
  headline: string;
  subline?: string;
  detail: string;
  tone: "success" | "warning" | "danger";
} {
  if (canUnlockAdmissionDoors(result)) {
    return {
      headline: "Admission granted.",
      subline: "You may enter.",
      detail:
        "Confirmed on Stellar Testnet. Eligibility verified and context nullifier consumed.",
      tone: "success",
    };
  }

  if (result.mode === "simulate" && result.accepted) {
    return {
      headline: "Simulation passed (not admitted).",
      detail:
        "RPC simulation accepted the proof locally. No transaction was signed, no nullifier was consumed, and the doors remain closed.",
      tone: "warning",
    };
  }

  switch (result.error?.code) {
    case 3:
      return {
        headline: "Snapshot unavailable.",
        detail: result.error.recovery,
        tone: "danger",
      };
    case 4:
      return {
        headline: "Snapshot revoked.",
        detail: result.error.recovery,
        tone: "danger",
      };
    case 6:
      return {
        headline: "Chamber restricted.",
        detail: result.error.recovery,
        tone: "danger",
      };
    case 7:
      return {
        headline: "Invitation already used.",
        detail: result.error.recovery,
        tone: "danger",
      };
    case 8:
      return {
        headline: "Invalid proof.",
        detail: result.error.recovery,
        tone: "danger",
      };
    default:
      if (result.error?.name === "SubmissionCancelled") {
        return {
          headline: "Submission cancelled.",
          detail: result.error.recovery,
          tone: "warning",
        };
      }
      if (result.error?.name === "RpcOrNetworkError") {
        return {
          headline: "Network unavailable.",
          detail: result.error.recovery,
          tone: "danger",
        };
      }
      return {
        headline: "Admission denied.",
        detail:
          result.error?.recovery ||
          "Transaction failed without granting admission. The doors remain closed.",
        tone: "danger",
      };
  }
}

