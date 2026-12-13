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
  let choice: string | undefined;
  for (const [name, value] of Object.entries({
    Audio: AudioClip, fetch: async () => Response.json({listenOnly:true, choice}),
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

  voice.workingTurn("slow", true, "Is that enough to know dev is running it?", "I don't think so");
  voice.workingTurn("slow", false);
  t.mock.timers.tick(650);
  assert.deepEqual(captions.at(-1), { messageId: null, index: 0, text: "You’re leaning toward no." });
  await voice.speak("answer", "Here is the source.");
  assert.deepEqual(paused, ["/voice/negative.mp3"]);
  assert.equal(captions.at(-1)?.messageId, "answer");
  voice.workingTurn(null, false);
  assert.equal(paused.length, 1);
  voice.stopSpeech();

  voice.workingTurn("stop", true);
  voice.stopSpeech();
  voice.workingTurn("stop", true);
  t.mock.timers.tick(1000);
  assert.equal(played.length, 2);

  voice.workingTurn("next", true, "What makes Kubernetes pick up the change?", "some automated system");
  t.mock.timers.tick(650);
  assert.equal(captions.at(-1)?.text, "You’re thinking of automation.");
  voice.workingTurn(null, false);
  assert.equal(captions.at(-1), null);
  assert.equal(paused.at(-1), "/voice/automation.mp3");

  choice = "lookup";
  voice.workingTurn("decision", true, "", "Which file contains that?");
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(650);
  assert.equal(captions.at(-1)?.text, "Looking into that.");
  voice.workingTurn(null, false);

  choice = "quiet";
  voice.workingTurn("silent", true, "", "Stop");
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(650);
  assert.equal(captions.at(-1), null);
});

test("Decisions receives only the current exchange from a connected voice turn", async t => {
  const {mkdtempSync, rmSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const dir = mkdtempSync(tmpdir()+"/teacher-ack-");
  const env = {...process.env};
  process.env.TEACHER_DATA_DIR = dir;
  process.env.OPENAI_API_KEY = "test-only-key";
  t.after(() => {
    process.env = env;
    rmSync(dir, {recursive:true,force:true});
  });
  const {connectPlayback,closeVoice,recoverPlayback,voiceAcknowledgment} = await import("../server/voice");
  const prompt = "What makes Kubernetes pick up that change?";
  const lesson = {
    id:"lesson", active:"turn",
    pendingTurn:{text:"some automated system", action:"answer"},
    messages:[
      {role:"teacher",text:"Earlier material.\n\n"+prompt},
      {role:"teacher",text:"Old question",superseded:true},
      {role:"learner",text:"some automated system"},
    ],
  } as unknown as import("../shared/types").Lesson;
  let choice = "automation";
  const api = t.mock.method(globalThis, "fetch",async (url:string, init:RequestInit)=>{
    assert.equal(url,"https://api.openai.com/v1/decisions");
    const body = JSON.parse(String(init.body));
    assert.deepEqual(JSON.parse(body.input), {teacher:prompt,learner:"some automated system"});
    assert.equal(body.questions[0].type,"choice");
    return Response.json({answers:[{type:"choice",choice}]});
  });
  const signal = new AbortController().signal;
  assert.deepEqual(recoverPlayback("lesson","first"),{live:false});
  connectPlayback("lesson","session");
  assert.deepEqual(recoverPlayback("lesson","first"),{replaced:true});
  closeVoice("lesson","first");
  assert.deepEqual(recoverPlayback("lesson","session"),{live:false});
  t.after(()=>closeVoice("lesson"));
  assert.equal(await voiceAcknowledgment(lesson,"turn","old",signal),undefined);
  assert.equal(await voiceAcknowledgment(lesson,"old","session",signal),undefined);
  assert.equal(api.mock.callCount(),0);
  assert.equal(await voiceAcknowledgment(lesson,"turn","session",signal),"automation");
  choice = "unapproved speech";
  assert.equal(await voiceAcknowledgment(lesson,"turn","session",signal),undefined);
  lesson.pendingTurn!.text = "password='secret-example'";
  assert.equal(await voiceAcknowledgment(lesson,"turn","session",signal),undefined);
  assert.equal(api.mock.callCount(),2);
});
