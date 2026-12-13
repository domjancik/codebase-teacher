import test from "node:test";
import assert from "node:assert/strict";
import { LessonVoice, narrationCommand, type Playback, type SpokenCue } from "../src/voice";

test("a validated prefix can pause, resume and extend into the final answer", async t => {
  const played: Clip[] = [];
  class Clip {
    src = "";
    playbackRate = 1;
    onplaying?: () => void;
    onended?: () => void;
    async play() { played.push(this); this.onplaying?.(); }
    pause() {}
    removeAttribute() {}
    load() {}
  }
  for (const [name, value] of Object.entries({
    Audio: Clip, fetch: async () => Response.json({listenOnly:true}),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name));
  }
  const captions: (SpokenCue | null)[] = [];
  const playback: (Playback | null)[] = [];
  const noop = () => {};
  const voice = new LessonVoice("lesson", noop, noop, noop, noop, noop,
    c => captions.push(c), p => playback.push(p));
  await voice.open(true);
  voice.follow("a", "One.", true);
  voice.pause();
  voice.follow("a", "One. Two.", true);
  assert.equal(playback.at(-1)?.paused, true);
  assert.equal(captions.at(-1), null);
  assert.match(played[0].src, /&voice=coral$/);
  voice.setVoice("marin");
  assert.equal(played.length, 1);
  assert.equal(playback.at(-1)?.paused, true);
  voice.setRate(0.75);
  voice.resume();
  assert.equal(played[0], played[1]);
  played.at(-1)?.onended?.();
  assert.equal(captions.at(-1)?.text, "Two.");
  assert.match(played.at(-1)!.src, /&voice=marin$/);
  assert.equal(played.at(-1)?.playbackRate, 0.75);
  played.at(-1)?.onended?.();
  voice.follow("a", "One. Two. Three.", false);
  assert.equal(captions.at(-1)?.text, "Three.");
  assert.equal(played.length, 4);
  played.at(-1)?.onended?.();
  assert.equal(playback.at(-1)?.finished, true);
  voice.replay();
  for (const text of ["One.", "Two.", "Three."]) {
    assert.equal(captions.at(-1)?.text, text);
    assert.match(played.at(-1)!.src, /&voice=marin$/);
    assert.equal(played.at(-1)?.playbackRate, 0.75);
    played.at(-1)?.onended?.();
  }
  assert.equal(playback.at(-1)?.finished, true);
  voice.repeat();
  assert.equal(captions.at(-1)?.index, 2);
  voice.follow("b", "Draft.", true);
  voice.cancelPartialUnless();
  assert.equal(captions.at(-1), null);
  voice.follow("b", "Draft.", false);
  assert.equal(captions.at(-1), null);
});

test("only standalone narration requests control playback", () => {
  assert.equal(narrationCommand("Pause."), "pause");
  assert.equal(narrationCommand("Continue where you left off."), "resume");
  assert.equal(narrationCommand("Repeat that last part."), "repeat");
  assert.equal(narrationCommand("Explain that more slowly, please."), "slower");
  assert.equal(narrationCommand("Wait, why does this step fail?"), undefined);
  assert.equal(narrationCommand("Repeat the deployment on dev"), undefined);
});

test("a failed sentence retries in place, respects cancellation and stays resumable", async t => {
  const clips: Clip[] = [];
  class Clip {
    src = "";
    playbackRate = 1;
    onplaying?: () => void;
    onerror?: () => void;
    async play() { clips.push(this); this.onplaying?.(); }
    pause() {}
    removeAttribute() {}
    load() {}
  }
  for (const [name,value] of Object.entries({
    Audio: Clip, fetch: async () => Response.json({live:false}),
  })) {
    const original=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>original ? Object.defineProperty(globalThis,name,original) : Reflect.deleteProperty(globalThis,name));
  }
  const updates: (Playback|null)[]=[];
  const noop=()=>{};
  const voice=new LessonVoice("lesson",noop,noop,noop,noop,noop,noop,p=>updates.push(p));
  await voice.open(true);
  t.after(()=>voice.close());
  voice.setRate(1.25);
  await voice.speak("a","First. Second.",1,true);
  clips[0].onerror!();
  voice.follow("a","First. Second. Third.",false);
  await new Promise(r=>setTimeout(r,600));
  assert.equal(clips.length,2);
  assert.match(clips[1].src,/speech\/a\/1\?.*retry=1/);
  assert.equal(clips[1].playbackRate,1.25);
  clips[1].onerror!();
  await new Promise(r=>setTimeout(r,1650));
  clips[2].onerror!();
  assert.equal(updates.at(-1)?.paused,true);
  voice.resume();
  assert.match(clips[3].src,/speech\/a\/1\?/);
  clips[3].onerror!();
  voice.stopSpeech();
  await voice.speak("b","New answer.");
  await new Promise(r=>setTimeout(r,600));
  assert.equal(clips.length,5);
  assert.equal(updates.at(-1)?.messageId,"b");
});
