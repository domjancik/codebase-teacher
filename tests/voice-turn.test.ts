import { test } from "node:test";
import assert from "node:assert/strict";
import { VoiceTurn } from "../src/voice-turn";

test("ongoing speech, late transcript fragments and repeat events produce one learner turn", () => {
  const turn = new VoiceTurn();
  const first = { event_id: "a", delta: "A PR builds", start_ms: 20, end_ms: 700 };
  assert.equal(turn.append(first, 800), "A PR builds");
  assert.equal(turn.append(first, 830), undefined);
  turn.delegation(900);
  turn.activity(1500);
  assert.equal(turn.finish(1900), undefined);
  turn.append({event_id:"b", delta:" an image.", start_ms:970, end_ms:1800}, 2050);
  assert.equal(turn.finish(2600), undefined);
  assert.equal(turn.finish(3150), "A PR builds an image.");
  assert.equal(turn.append(first, 3300), undefined);
  assert.equal(turn.finish(4000), undefined);
});

test("ordinary answers auto-submit after a pause and a new utterance uses its own boundary", () => {
  const turn = new VoiceTurn();
  turn.append({delta:"The worker takes over.", start_ms:90, end_ms:450}, 500);
  assert.equal(turn.finish(2500), "The worker takes over.");
  turn.delegation(300);
  turn.append({delta:"After enqueue.", start_ms:2900, end_ms:3350}, 3500);
  assert.equal(turn.finish(4600), undefined);
  assert.equal(turn.finish(5500), "After enqueue.");
});

test("a confirmed handoff counts silence already measured while waiting for the transcript", () => {
  const turn = new VoiceTurn();
  turn.activity(1000);
  turn.append({delta:"The queue.", start_ms:400, end_ms:1050}, 1900);
  turn.delegation(1100);
  assert.equal(turn.finish(2100), undefined);
  assert.equal(turn.finish(2250), "The queue.");
});
