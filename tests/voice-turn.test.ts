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

test("loud activity, fragmented backchannels and sound labels leave playback alone", () => {
  for (const fragments of [[], ["Mm", "-hmm."], ["Yeah,", " okay."], ["I s", "ee."],
    ["That makes s", "ense."], ["[background noise", "]"], ["Um"]]) {
    const turn = new VoiceTurn();
    for (let t = 0; t <= 500; t += 50) turn.activity(t, true);
    for (const [i, delta] of fragments.entries()) {
      turn.append({delta, start_ms: 200 + 90*i, end_ms: 290 + 90*i}, 650 + 90*i, true);
      assert.equal(turn.hasFloor, false, fragments.join(""));
    }
    turn.delegation(800);
    assert.equal(turn.finish(3000), undefined);
  }
});

test("a clear command or continuing thought takes the floor and keeps its first words", () => {
  for (const [lead, rest] of [["Mm-hmm. ", "Wait."], ["The ", "image gets built first."]]) {
    const turn = new VoiceTurn();
    turn.append({delta:lead,start_ms:0,end_ms:300}, 310, true);
    assert.equal(turn.hasFloor, false);
    turn.append({delta:rest,start_ms:300,end_ms:700}, 800, true);
    assert.equal(turn.hasFloor, true);
    assert.equal(turn.finish(3000), lead + rest);
    assert.equal(turn.hasFloor, false);
  }
});

test("a delayed acknowledgment is ignored and a separate one-word answer after playback is kept", () => {
  const turn = new VoiceTurn();
  turn.activity(100, true);
  turn.append({delta:"Right.", start_ms:0, end_ms:150}, 480, false);
  assert.equal(turn.hasFloor, false);
  turn.activity(800, false);
  turn.append({delta:"Yes.", start_ms:800, end_ms:1050}, 1200, false);
  assert.equal(turn.hasFloor, true);
  assert.equal(turn.finish(3200), "Yes.");
});
