import assert from "node:assert/strict";
import test from "node:test";
import { LessonVoice, type SpokenCue } from "../src/voice";

test("working acknowledgments yield to the answer, interruption and fast turns", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const played: string[] = [];
  const paused: string[] = [];
  const captions: (SpokenCue | null)[] = [];
  class AudioClip {
    src = "";
    onplaying?: () => void;
    async play() { played.push(this.src); this.onplaying?.(); }
    pause() { paused.push(this.src); }
    removeAttribute() {}
    load() {}
  }
  for (const [name, value] of Object.entries({
    Audio: AudioClip, fetch: async () => Response.json({listenOnly:true}),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name));
  }
  const noop = () => {};
  const voice = new LessonVoice("test", noop, noop, noop, noop, noop, c => captions.push(c));
  await voice.open(true);

  voice.workingTurn("fast", true);
  t.mock.timers.tick(200);
  voice.workingTurn(null, false);
  t.mock.timers.tick(1000);
  assert.deepEqual(played, []);

  voice.workingTurn("slow", true);
  voice.workingTurn("slow", false);
  t.mock.timers.tick(650);
  assert.deepEqual(captions.at(-1), { messageId: null, index: 0, text: "Looking into that." });
  await voice.speak("answer", "Here is the source.");
  assert.deepEqual(paused, ["/voice/looking-into-that.mp3"]);
  assert.equal(captions.at(-1)?.messageId, "answer");
  voice.workingTurn(null, false);
  assert.equal(paused.length, 1);
  voice.stopSpeech();

  voice.workingTurn("stop", true);
  voice.stopSpeech();
  voice.workingTurn("stop", true);
  t.mock.timers.tick(1000);
  assert.equal(played.length, 2);

  voice.workingTurn("next", true);
  t.mock.timers.tick(650);
  assert.equal(captions.at(-1)?.text, "Let me check.");
  voice.workingTurn(null, false);
  assert.equal(captions.at(-1), null);
  assert.equal(paused.at(-1), "/voice/let-me-check.mp3");
});
