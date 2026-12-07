import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_REVELATION_CONFIG,
  clamp01,
  rangeProgress,
  smoothstep,
} from "../revelationConfig.ts";

test("Phase 01 and Phase 02 timeline thresholds are monotonic and bounded", () => {
  const c = DEFAULT_REVELATION_CONFIG;
  assert.ok(c.trackHeightSvh >= 400);
  assert.ok(c.arrowFade.start >= 0 && c.arrowFade.end > c.arrowFade.start);
  assert.ok(c.mask.silhouetteStart < c.mask.surfaceEmergence);
  assert.ok(c.mask.surfaceEmergence < c.mask.prominenceEnd);
  assert.ok(c.mask.prominenceEnd < c.mask.fadeOutStart);
  assert.ok(c.mask.fadeOutStart < c.mask.fadeOutEnd);
  assert.ok(c.headline.start < c.headline.end);
  assert.ok(c.headline.end < c.headline.fadeOutStart);
  assert.ok(c.memoryPrompt.resetBelow < c.memoryPrompt.triggerAt);
  assert.ok(c.mask.fadeOutEnd < c.memoryPrompt.triggerAt);
  assert.ok(c.memoryPrompt.triggerAt < c.summit.resetBelow);
  assert.ok(c.summit.resetBelow < c.summit.triggerAt);
  assert.ok(c.summit.triggerAt < c.summit.fadeOutStart);
  assert.ok(c.summit.fadeOutStart < c.summit.fadeOutEnd);
  assert.ok(c.album.resetBelow < c.album.triggerAt);
  assert.ok(c.summit.fadeOutEnd < c.album.triggerAt);
  assert.ok(c.album.triggerAt < c.album.closeBelow);
  assert.ok(c.album.closeBelow < c.album.openAt);
  assert.ok(c.album.openAt < c.album.spread1Below);
  assert.ok(c.album.spread1Below < c.album.spread2At);
  assert.ok(c.album.spread2At < c.ticket.liftStart);
  assert.ok(c.ticket.liftStart < c.album.fadeOutStart);
  assert.ok(c.album.fadeOutStart < c.album.fadeOutEnd);
  assert.ok(c.album.fadeOutEnd < c.ticket.captionResetBelow);
  assert.ok(c.ticket.captionResetBelow < c.ticket.captionTriggerAt);
  assert.ok(c.ticket.captionTriggerAt < c.ticket.heroEnd);
  assert.ok(c.ticket.heroEnd < c.ticket.fadeOutStart);
  assert.ok(c.ticket.fadeOutStart < c.ticket.fadeOutEnd);
  assert.ok(c.ticket.fadeOutEnd < c.threshold.visibleAt);
  assert.ok(c.threshold.visibleAt < c.threshold.seamStart);
  assert.ok(c.threshold.seamStart < c.threshold.doorStart);
  assert.ok(c.threshold.doorStart < c.threshold.doorFull);
  assert.ok(c.threshold.approachStart < c.threshold.approachEnd);
  assert.ok(c.threshold.firstLineResetBelow < c.threshold.firstLineTriggerAt);
  assert.ok(c.threshold.firstLineTriggerAt < c.threshold.firstLineExitAt);
  assert.ok(c.threshold.secondLineResetBelow < c.threshold.secondLineTriggerAt);
  assert.ok(c.threshold.actionResetBelow < c.threshold.actionTriggerAt);
  assert.ok(c.threshold.actionTriggerAt <= 1);
});

test("progress helpers clamp and smoothstep accurately", () => {
  assert.equal(clamp01(-0.5), 0);
  assert.equal(clamp01(1.5), 1);
  assert.ok(Math.abs(rangeProgress(0.25, 0.2, 0.4) - 0.25) < 1e-12);
  assert.equal(smoothstep(0), 0);
  assert.equal(smoothstep(0.5), 0.5);
  assert.equal(smoothstep(1), 1);
});
