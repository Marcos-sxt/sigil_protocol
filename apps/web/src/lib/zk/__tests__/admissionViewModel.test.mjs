import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_PERSONAS } from "../crypto.ts";
import {
  canUnlockAdmissionDoors,
  chamberAvailabilityLabel,
  classifyWitnessFailure,
  deriveChamberAvailability,
  formatVerdictOutcome,
} from "../admissionViewModel.ts";

test("only confirmed live admission with txHash and consumed nullifier unlocks doors", () => {
  assert.equal(canUnlockAdmissionDoors(null), false);
  assert.equal(canUnlockAdmissionDoors(undefined), false);

  assert.equal(
    canUnlockAdmissionDoors({
      mode: "simulate",
      accepted: true,
      nullifierUsedAfter: false,
    }),
    false
  );

  assert.equal(
    canUnlockAdmissionDoors({
      mode: "live",
      accepted: false,
      txHash: "abc",
      nullifierUsedAfter: false,
    }),
    false
  );

  assert.equal(
    canUnlockAdmissionDoors({
      mode: "live",
      accepted: true,
      nullifierUsedAfter: true,
    }),
    false
  );

  assert.equal(
    canUnlockAdmissionDoors({
      mode: "live",
      accepted: true,
      txHash: "3d2ac0b9b66135022a9965e332bf89d3553f3794ea43c9462d85bd4c564dc18a",
      nullifierUsedAfter: true,
    }),
    true
  );
});

test("distinct error mapping covers #6, #7, #8, cancellation, simulation, and RPC outages", () => {
  const simPass = formatVerdictOutcome({
    mode: "simulate",
    accepted: true,
    nullifierUsedAfter: false,
  });
  assert.equal(simPass.headline, "Simulation passed (not admitted).");
  assert.equal(simPass.tone, "warning");

  const unauthorized = formatVerdictOutcome({
    mode: "live",
    accepted: false,
    nullifierUsedAfter: false,
    error: {
      code: 6,
      name: "UnauthorizedContext",
      headline: "Chamber disabled",
      recovery: "Select an enabled chamber.",
      raw: "Error(Contract, #6)",
    },
  });
  assert.equal(unauthorized.headline, "Chamber restricted.");

  const replay = formatVerdictOutcome({
    mode: "live",
    accepted: false,
    nullifierUsedAfter: true,
    error: {
      code: 7,
      name: "NullifierAlreadyUsed",
      headline: "Replay",
      recovery: "Already used.",
      raw: "Error(Contract, #7)",
    },
  });
  assert.equal(replay.headline, "Invitation already used.");

  const invalid = formatVerdictOutcome({
    mode: "live",
    accepted: false,
    nullifierUsedAfter: false,
    error: {
      code: 8,
      name: "InvalidProof",
      headline: "Invalid",
      recovery: "Nullifier not consumed.",
      raw: "Error(Contract, #8)",
    },
  });
  assert.equal(invalid.headline, "Invalid proof.");

  const cancelled = formatVerdictOutcome({
    mode: "live",
    accepted: false,
    nullifierUsedAfter: false,
    error: {
      code: null,
      name: "SubmissionCancelled",
      headline: "Submission cancelled.",
      recovery: "Cancelled in Freighter.",
      raw: "User declined access",
    },
  });
  assert.equal(cancelled.headline, "Submission cancelled.");

  const carol = DEMO_PERSONAS.find((p) => p.id === "carol");
  const dave = DEMO_PERSONAS.find((p) => p.id === "dave");
  const impostor = DEMO_PERSONAS.find((p) => p.id === "impostor");
  assert.match(classifyWitnessFailure(carol, "Assert Failed").detail, /guest list/i);
  assert.match(classifyWitnessFailure(dave, "Assert Failed").detail, /Platinum/i);
  assert.match(classifyWitnessFailure(impostor, "Assert Failed").detail, /binding/i);
});

test("chamber operational availability derives honestly from live contract state", () => {
  assert.equal(
    chamberAvailabilityLabel(
      deriveChamberAvailability({ rpcLoading: true, liveChamber: undefined })
    ),
    "Checking…"
  );
  assert.equal(
    chamberAvailabilityLabel(
      deriveChamberAvailability({ rpcLoading: false, liveChamber: undefined })
    ),
    "Unavailable"
  );
  assert.equal(
    chamberAvailabilityLabel(
      deriveChamberAvailability({
        rpcLoading: false,
        liveChamber: {
          id: "vault-restricted",
          label: "masquerade:vault-restricted:v1",
          title: "Restricted Vault",
          subtitle: "",
          actionContext: "1",
          enabled: false,
          claimCount: 0,
        },
        nullifierUsed: false,
      })
    ),
    "Restricted"
  );
  assert.equal(
    chamberAvailabilityLabel(
      deriveChamberAvailability({
        rpcLoading: false,
        liveChamber: {
          id: "velvet-salon",
          label: "masquerade:velvet-salon:v1",
          title: "Velvet Salon",
          subtitle: "",
          actionContext: "2",
          enabled: true,
          claimCount: 1,
        },
        nullifierUsed: true,
      })
    ),
    "Already entered"
  );
  assert.equal(
    chamberAvailabilityLabel(
      deriveChamberAvailability({
        rpcLoading: false,
        liveChamber: {
          id: "grand-ball",
          label: "masquerade:grand-ball:v1",
          title: "Grand Ballroom",
          subtitle: "",
          actionContext: "3",
          enabled: true,
          claimCount: 0,
        },
        nullifierUsed: null,
        checkingNullifiers: true,
      })
    ),
    "Checking…"
  );
  assert.equal(
    chamberAvailabilityLabel(
      deriveChamberAvailability({
        rpcLoading: false,
        liveChamber: {
          id: "grand-ball",
          label: "masquerade:grand-ball:v1",
          title: "Grand Ballroom",
          subtitle: "",
          actionContext: "3",
          enabled: true,
          claimCount: 0,
        },
        nullifierUsed: false,
      })
    ),
    "Available"
  );
});

