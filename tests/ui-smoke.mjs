import { chromium } from "@playwright/test";

import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chrome" }),
  p = await b.newPage({ viewport: { width: 1350, height: 900 } });
p.setDefaultTimeout(8000);
const lesson = {
  id: "alpha",
  target: {
    mode: "Teach-back",
    repo: "test",
    head: "abcdef123",
    input: { headRef: "HEAD" },
  },
  messages: [
    {
      id: "opener",
      role: "teacher",
      text: "First **word**. Can Argo Events send HTTP requests?",
      evidence: [],
    },
  ],
  card: { recap: "", decisions: [], version: 1 },
  provider: "codex",
  metrics: {},
  context: "Code only",
  state: "listening",
  active: null,
  seq: 1,
  evidence: [],
  board: [],
};
const events = [],
  errors = [];
let failure = 503,
  delay = 0;
let releaseProvider;
const providerGate = new Promise((resolve) => {
  releaseProvider = resolve;
});
const reports = ["Dev image tag", "Production rollout"].map((title,i)=>({
  id:"report-"+i, title, findings:[], sources:[], proposals:[], unknowns:[]
}));
const second = {
  tangents: reports.map(({id,title})=>({id,title,after:"opener"})),
  ...lesson,
  id: "beta",
  target: { ...lesson.target, repo: "another" },
  messages: [{ ...lesson.messages[0], text: "Second lesson" }],
};
p.on("pageerror", (e) => errors.push(String(e)));
await p.route("**/*", async (r) => {
  const url = new URL(r.request().url()),
    path = url.pathname;
  if (!path.startsWith("/api/"))
    return r.fulfill({ path: "dist" + (path === "/" ? "/index.html" : path) });
  if (path === "/api/config")
    return r.fulfill({
      json: { links:{"demo-cd":"sample-org"},voice: true, provider: "codex", target: { checkoutPath: null } },
    });
  if (path === "/api/catalog") return r.fulfill({ json: { repositories: [{
    id:"demo-mono",name:"demo-mono",system:"Platform",checkoutPath:"/test",
    tracks:[{id:"deployment-model",title:"Deployment model",paths:["guides"]},
      {id:"order-lifecycle",title:"Order lifecycle",paths:["orders"]}]
  }] } });
  if (path === "/api/lessons")
    return r.fulfill({
      json: [
        { id: "beta", repo: "another", head: "123456789", mode: "Teach-back" },
      ],
    });
  if (path.endsWith("/concepts")) {
    const key = r.request().postDataJSON();
    assert.equal(key.term, "word");
    assert.equal(key.start, 6);
    lesson.concepts = [{...key, context:"First word."}];
    return r.fulfill({json:lesson});
  }
  if (path.endsWith("/provider")) {
    await providerGate;
    return r.fulfill({ json: { ...lesson, provider: "claude", seq: 100 } });
  }
  if (path.endsWith("/beta/reports"))
    return r.fulfill({json:{...second,seq:2,tangents:undefined,
      investigation:{pins:[],reports},
      messages:[...second.messages,...reports.map(r=>({...lesson.messages[0],id:r.id,text:r.title+" answer"}))]
    }});
  if (path.endsWith("/beta/resume"))
    return r.fulfill({json:{...second,seq:3}});
  if (path.endsWith("/open"))
    return r.fulfill({ json: path.includes("/beta/") ? second : lesson });

  if (path.endsWith("/voice/recover")) return r.fulfill({json:{live:false}});
  if (path.endsWith("/voice")) return r.fulfill({ json: { sdp: "answer" } });
  if (path.endsWith("/turn")) {
    events.push(r.request().postDataJSON());
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return r.fulfill({ json: { turnId: "turn" } });
  }
  if (failure) {
    const status = failure;
    failure = 0;
    return r.fulfill({ status, json: { error: "Simulated failure" } });
  }
  return r.fulfill({ json: lesson });
});
await p.addInitScript(() => {
  localStorage.setItem("teacher.lesson", "alpha");
  window.EventSource = class {
    static OPEN = 1;
    static CLOSED = 2;
    readyState = 1;
    constructor() {
      window.sse = this;
    }
    close() {}
  };
  window.RTCPeerConnection = class {
    constructor() { window.peerCreated = true; }
    iceGatheringState = "complete";
    localDescription = { sdp: "ok" };
    createDataChannel() {
      return (window.channel = {});
    }
    addTrack() {}
    createOffer() {}
    setLocalDescription() {}
    setRemoteDescription(s) {
      this.remoteDescription = s;
    }
    close() {}
  };
  window.AudioContext = class {
    createAnalyser() {
      return {
        getByteTimeDomainData(a) {
          a.fill(128);
        },
      };
    }
    createMediaStreamSource() {
      return { connect() {} };
    }
    close() {}
  };
  window.media = [];
  window.Audio = class {
    play() {
      if (this.src.startsWith("/api/voice/preview/")) window.sample = this;
      else window.media.push(this.src);
      window.nowAudio = this;
      this.onplaying();
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      this.onpause?.();
    }
    load() {}
    removeAttribute() {}
  };
  navigator.mediaDevices.getUserMedia = async () => {
    const a = (window.track = { enabled: true, stop() {} });
    return { getTracks: () => [a], getAudioTracks: () => [a] };
  };
});
const emit = (type = "snapshot") =>
  p.evaluate((event) => window.sse.onmessage({ data: JSON.stringify(event) }), {
    type,
    turnId: lesson.active,
    seq: lesson.seq,
  });
try {
  await p.goto("http://127.0.0.1:49095");
  await p.getByTitle("Connect microphone").waitFor();
  const theme = p.getByRole("combobox", {name:"Color theme"});
  const canvasColor = () => p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  assert.equal(await theme.inputValue(), "system");
  await p.emulateMedia({colorScheme:"light"});
  const light = await canvasColor();
  await p.emulateMedia({colorScheme:"dark"});
  const dark = await canvasColor();
  assert.notEqual(light, dark);
  assert.notEqual(await p.locator(".lesson").evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
  await theme.selectOption("light");
  assert.equal(await canvasColor(), light);
  await theme.selectOption("dark");
  await p.emulateMedia({colorScheme:"light"});
  assert.equal(await canvasColor(), dark);
  const customize = () => p.getByRole("button", {name:"Customize teacher"}).click();
  const editor = p.getByRole("dialog", {name:"Customize teacher"});
  const saveTeacher = () => editor.getByRole("button", {name:"Save changes"}).click();
  await customize();
  const hair = editor.getByRole("combobox",{name:"Hair",exact:true});
  const beard = editor.getByRole("combobox",{name:"Facial hair",exact:true});
  const eyewear = editor.getByRole("combobox",{name:"Eyewear"});
  assert.equal(await eyewear.inputValue(),"Auto");
  const mint = editor.getByRole("radio",{name:"Mint frames"});
  await mint.check();
  await eyewear.selectOption("None");
  await mint.waitFor({state:"hidden"});
  await eyewear.selectOption("Cat eye");
  assert.ok(await mint.isChecked());
  await eyewear.selectOption("Browline");
  assert.ok(await mint.isChecked());
  for (const style of ["Bob", "Long waves", "Space buns", "Side ponytail", "Braids"]) {
    await hair.selectOption(style);
    assert.equal(await hair.inputValue(), style);
  }
  await hair.selectOption("Long waves");
  await beard.selectOption("Beard");
  await editor.getByLabel("Name").fill("Nova");
  const voicePicker = editor.getByLabel("Voice");
  const preview = editor.getByRole("button",{name:"Preview voice"});
  const stopPreview = editor.getByRole("button",{name:"Stop preview"});
  await preview.click();
  assert.equal(await p.evaluate(()=>window.sample.src), "/api/voice/preview/coral");
  const labels = await voicePicker.locator("option").allTextContents();
  assert.ok(labels.every(label => / · (Male|Female|Neutral)$/.test(label)));
  assert.ok(labels.includes("Coral · Female") && labels.includes("Alloy · Neutral"));
  await voicePicker.selectOption("cedar");
  await preview.waitFor();
  assert.ok(await p.evaluate(()=>window.sample.paused));
  await preview.click();
  assert.equal(await p.evaluate(()=>window.sample.src), "/api/voice/preview/cedar");
  await p.evaluate(()=>window.sample.onerror());
  await editor.getByText(/Couldn’t play/).waitFor();
  await preview.click();
  await stopPreview.click();
  assert.ok(await p.evaluate(()=>window.sample.paused));
  assert.equal(await voicePicker.locator("option:checked").textContent(), "Cedar · Male");
  for (const name of ["Sky", "Scarf", "Spark"])
    await editor.getByRole("radio",{name}).check();
  await editor.locator(".teacherPreview").getByText("Nova").waitFor();
  await saveTeacher();
  await p.locator(".presenter .teacherName").getByText("Nova").waitFor();
  await customize();
  assert.equal(await eyewear.inputValue(),"Browline");
  assert.ok(await mint.isChecked());
  assert.equal(await hair.inputValue(),"Long waves");
  assert.equal(await beard.inputValue(),"Beard");
  await editor.getByText("Reset to defaults").click();
  assert.equal(await eyewear.inputValue(),"Auto");
  assert.ok(await editor.getByRole("radio",{name:"Original frames"}).isChecked());
  assert.equal(await hair.inputValue(),"None");
  assert.equal(await beard.inputValue(),"None");
  await p.keyboard.press("Escape");
  await editor.waitFor({state:"detached"});
  assert.equal(await p.locator(".teacherName").innerText(),"Nova");
  assert.deepEqual(await p.evaluate(()=>[!!window.track,window.media.length]),[false,0]);
  const msg = p.getByLabel("Message to teacher");
  const height = (await msg.boundingBox()).height;
  await msg.fill("Line one");
  await msg.press("Shift+Enter");
  await msg.pressSequentially("Line two");
  assert.ok((await msg.boundingBox()).height > height);
  const settings = p.getByRole("button", { name: "Lesson settings" });
  await settings.focus();
  await p.keyboard.press("Enter");
  await p.getByLabel("Balanced",{exact:true}).waitFor({state:"attached"});
  await p.locator(".preferences").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".preferences").waitFor({state:"hidden"});
  assert.equal(await msg.inputValue(),"Line one\nLine two");
  await msg.fill("saved");
  await emit();
  await p.getByText("Reconnecting to the lesson…").waitFor();
  await p.getByText("Reconnecting to the lesson…").waitFor({ state: "hidden" });
  assert.equal(await msg.inputValue(), "saved");
  await p.getByRole("button", { name: "Give me a hint" }).click();
  await p.waitForTimeout(100);
  assert.equal(await msg.inputValue(), "saved");
  delay = 500;
  await msg.press("Enter");
  await msg.fill("new message");
  await p.waitForTimeout(650);
  assert.equal(await msg.inputValue(), "new message");
  for (const width of [390, 1350]) {
    await p.setViewportSize({ width, height: 844 });
    await p.getByTitle("Listen only").click();
    await p.locator("mark.spokenCue").first().waitFor();
    const hint = p.getByRole("button", {name:"Explain Argo Events",exact:true});
    const plays = await p.evaluate(() => window.media.length);
    await hint.click();
    await p.locator(".termPopup p").filter({hasText:"RabbitMQ"}).waitFor();
    const box = await p.locator(".termPopup").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width);
    await p.keyboard.press("Escape");
    await hint.press("Enter");
    await p.locator(".termPopup p").waitFor();
    await p.getByLabel("Close explanation").click();
    assert.equal(await p.evaluate(() => window.media.length), plays);
    assert.equal(await p.getByLabel("Hands-free").count(), 0);
    assert.equal(await p.evaluate(() => !!window.track || !!window.peerCreated), false);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    await p.getByTitle("Stop listening").click();
    assert.equal(await msg.inputValue(), "new message");
  }
  await p.getByTitle("Connect microphone").click();
  await p.locator("mark.spokenCue").first().waitFor();
  const beforeSave = await p.evaluate(() => window.media.length);
  await p.locator(".teacherReply strong").first().evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await p.getByText("Save for later", {exact:true}).click();
  await p.locator("mark.spokenCue .savedTerm").first().waitFor();
  assert.equal(await p.evaluate(() => window.media.length), beforeSave);
  await p.getByTitle("Pause narration").click();
  await p.getByTitle("Resume narration").click();
  await p.locator('[data-sentence="1"]').first().click();
  await p
    .locator("mark.spokenCue")
    .filter({ hasText: "Can Argo Events send HTTP requests?" })
    .waitFor();
  await p.evaluate(() => nowAudio.onended());
  await p.getByTitle("Replay full reply").click();
  await p.locator("mark.spokenCue .savedTerm").first().waitFor();
  await p.evaluate(() => nowAudio.onended());
  await p.locator("mark.spokenCue").filter({ hasText: "Can Argo Events send HTTP requests?" }).first().waitFor();
  await p.getByLabel("Narration speed").selectOption("0.75");
  assert.equal(await p.evaluate(() => nowAudio.playbackRate), 0.75);
  await p.getByLabel("Hands-free").uncheck();
  await p.keyboard.down("Alt");
  await p.keyboard.down("Space");
  assert.equal(await p.evaluate(() => track.enabled), true);
  await p.keyboard.up("Alt");
  assert.equal(await p.evaluate(() => track.enabled), false);
  await p.keyboard.up("Space");
  await p.keyboard.down("Alt");
  await p.keyboard.down("Space");
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert.equal(await p.evaluate(() => track.enabled), false);
  await p.keyboard.up("Alt");
  await p.keyboard.up("Space");
  // Losing the data channel must keep the muted track and current audio.
  const reconnect = p.waitForRequest(r=>r.url().endsWith("/voice") && r.postDataJSON().recovering);
  await p.evaluate(()=>{ window.oldTrack=track; window.oldAudio=nowAudio; channel.onclose(); });
  await reconnect;
  assert.ok(await p.evaluate(()=>track===oldTrack && !track.enabled && nowAudio===oldAudio));
  await p.getByLabel("Hands-free").check();
  // The opening question can finish before the reference model is ready.
  lesson.evidence = [{id:"src",kind:"code",revision:lesson.target.head,freshness:"current",path:"handler.ts",text:"accept()",start:1,end:1}];
  lesson.board = [{
    id:"route",type:"timeline",title:"Job",revision:lesson.target.head,freshness:"current",
    evidence:["src"],steps:[{id:"job",label:"Accept and enqueue.",evidence:["src"]}],
    flow:[
      {owner:"API",name:"Handler",via:"start",action:"Accept",claim:0},
      {owner:"Jobs",name:"Queue",via:"queue",action:"Enqueue",claim:0},
    ],
  }];
  lesson.active = "preparation";
  lesson.seq++;
  await emit("started");
  await p.getByTitle("Pause narration").waitFor();
  await p.locator(".conversation .thinking").waitFor();
  await p.evaluate(() => nowAudio.onended());
  const submitted = p.waitForRequest((r) => r.url().endsWith("/turn"));
  await p.evaluate(() =>
    channel.onmessage({
      data: JSON.stringify({
        delta: "Yes.",
        type: "session.input_transcript.delta",
        start_ms: 1,
        end_ms: 9,
      }),
    }),
  );
  assert.equal((await submitted).postDataJSON().text, "Yes.");
  assert.equal((await submitted).postDataJSON().visibleScene, "route");
  assert.equal(await msg.inputValue(), "new message");
  lesson.active = "turn";
  lesson.seq++;
  lesson.partial = {
    id: "turn",
    role: "teacher",
    text: "Here is the beginning.",
    evidence: ["src"],
    sceneId:"route",
    pointing:[{stop:0,text:"Here is the beginning.",evidence:["src"]}],
  };
  await emit("partial");
  await p
    .locator("mark.spokenCue")
    .filter({ hasText: "Here is the beginning." })
    .waitFor();
  const pointed = p.locator('.flowStop[data-teacher-pointer="handoff"] strong');
  assert.deepEqual(await pointed.allTextContents(),["Handler"]);
  const marker = p.locator(".teacherMarker[data-active]");
  await marker.waitFor();
  await p.evaluate(() => {
    window.pointerMoves = [];
    document.querySelector(".teacherMarker").addEventListener("transitionrun", event => {
      if (event.propertyName === "transform") window.pointerMoves.push(event.propertyName);
    });
  });
  await p.evaluate(() => nowAudio.onended());
  lesson.partial.pointing.push({stop:1,text:"Here is the ending.",evidence:["src"]});
  lesson.partial.text += "\n\nHere is the ending.";
  lesson.seq++;
  await emit("partial");
  await p
    .locator("mark.spokenCue")
    .filter({ hasText: "Here is the ending." })
    .waitFor();
  assert.deepEqual(await pointed.allTextContents(),["Queue"]);
  assert.equal(await p.getByLabel("Scene step").inputValue(),"1");
  async function checkQuestion() {
    const bubble = p.locator(".nearNote .captions");
    assert.equal(await bubble.innerText(),"What runs next?");
    assert.equal(await bubble.locator("strong").innerText(), "runs");
    assert.equal(await bubble.locator("code").innerText(), "next");
  }
  assert.equal(await p.locator(".nearNote .captions").innerText(),"Here is the ending.");
  await p.waitForFunction(() => window.pointerMoves.length === 1);
  await marker.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const dot = await marker.boundingBox();
  const stop = await p.locator(".flowStop[data-teacher-pointer]").boundingBox();
  assert.ok(Math.abs(dot.x + dot.width / 2 - stop.x) < 1);
  const overlay = p.locator(".board > .floatingNote");
  await overlay.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  const verifyClearBoard = async () => {
    await p.waitForFunction(() => !document.querySelector(".floatingNote").getAnimations()
      .some(a => a.effect.getKeyframes().some(k => k.transform)));
    assert.ok(await overlay.evaluate(el=>{
      const note = el.getBoundingClientRect();
      return [...document.querySelectorAll(".flowFrame,.teachingMap,.source")].every(node=>{
        const b = node.getBoundingClientRect();
        return note.bottom<=b.top || note.top>=b.bottom || note.left>=b.right || note.right<=b.left;
      });
    }), "Teacher must leave all visible materials unobstructed");
  };
  await verifyClearBoard();
  assert.equal(await overlay.getAttribute("data-position"), "context");
  assert.equal(await overlay.locator(".nearNote .lessonTeacher").count(),0);
  assert.equal(await overlay.locator(".lessonTeacher + .nearNote").count(),1);
  // A second dense material leaves no blank area. Keep the caption beside
  // the highlighted flow, then clear the highlight even in a full-board flow.
  await overlay.evaluate(async el => {
    const board = el.closest(".board");
    const flow = board.querySelector(".flowFrame");
    const extra = document.createElement("div");
    extra.className = "source";
    extra.style.cssText = "position:absolute;inset:0;opacity:0";
    board.append(extra);
    const check = async node => {
      board.dispatchEvent(new Event("scroll"));
      await Promise.all(el.getAnimations().map(a=>a.finished));
      const a = el.getBoundingClientRect(), b = node.getBoundingClientRect();
      if (!el.querySelector(".nearNote").offsetWidth ||
          (a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top))
        throw Error("Crowded board hid the caption or covered focus");
    };
    await check(flow);
    extra.innerHTML = '<div data-teacher-pointer="node" style="width:50px;height:40px"></div>';
    await check(flow.querySelector("[data-teacher-pointer]"));
    extra.remove();
    board.dispatchEvent(new Event("scroll"));
  });
  await verifyClearBoard();
  const bubble = await overlay.boundingBox();
  const center = { x:bubble.x+bubble.width/2, y:bubble.y+bubble.height/2 };
  const reveal = async (selector, open) => {
    await p.waitForFunction(([selector,open])=>{
      const style = getComputedStyle(document.querySelector(selector));
      const radius = parseFloat(style.getPropertyValue("--reveal-radius"));
      return style.opacity==="1" && style.maskImage.includes("radial-gradient") &&
        (open ? radius >= (selector === ".rail" ? 180 : 140) && style.maskImage.includes("80%") &&
          style.maskImage.includes("rgba(0, 0, 0, 0.1)") : radius===0);
    },[selector,open]);
  };
  await p.mouse.move(center.x,center.y);
  await reveal(".floatingNote",true);
  assert.ok(await p.evaluate(({x,y})=>!document.elementFromPoint(x,y)?.closest(".floatingNote"),center));
  await p.mouse.move(5,5);
  await reveal(".floatingNote",false);
  const boardWidth = async () => (await p.locator(".board").boundingBox()).width;
  const splitWidth = await boardWidth();
  await p.getByRole("button",{name:"Float chat"}).click();
  const fullWidth = await boardWidth();
  assert.ok(fullWidth>splitWidth);
  await p.waitForTimeout(450);
  await verifyClearBoard();
  const rail = await p.locator(".rail").boundingBox();
  assert.ok((await overlay.boundingBox()).x >= rail.x+rail.width);
  await p.mouse.move(rail.x+rail.width/2,rail.y+rail.height/2);
  await reveal(".rail",true);
  await p.mouse.move(rail.x+150, rail.y+240);
  await p.waitForFunction(()=>document.querySelector(".rail").style.getPropertyValue("--peek-x")==="150px");

  await p.getByRole("button",{name:"Hide chat"}).click();
  assert.equal(await boardWidth(),fullWidth);
  await p.getByRole("button",{name:"Show chat"}).click();
  await msg.focus();
  await p.locator(".conversation").hover();
  await reveal(".rail",false);
  await p.getByRole("button",{name:"Dock chat"}).click();
  assert.equal(await boardWidth(),splitWidth);
  await p.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await marker.evaluate(el => getComputedStyle(el).transitionDuration), "0s");
  await p.emulateMedia({reducedMotion:"no-preference"});
  lesson.partial.text += "\n\nWhat **runs** `next`?";
  lesson.messages.push(lesson.partial);
  delete lesson.partial;
  lesson.seq++;
  lesson.active = null;
  await emit("completed");
  await p.waitForTimeout(150);
  assert.equal(
    await p.evaluate(
      () => media.filter((s) => s.includes("/speech/turn/")).length,
    ),
    2,
  );
  await p.evaluate(() =>
    channel.onmessage({
      data: JSON.stringify({
        delta: "Pause.",
        type: "session.input_transcript.delta",
        start_ms: 10,
        end_ms: 300,
      }),
    }),
  );
  await p.getByTitle("Resume narration").waitFor();
  await p.locator('.floatingNote[data-position="home"]').waitFor();
  await p.waitForTimeout(1050);
  await verifyClearBoard();
  assert.equal((await overlay.locator(".floatingFigure").boundingBox()).width, 224);
  assert.ok((await overlay.boundingBox()).x < bubble.x, "Teacher returns toward the left corner");

  await p.waitForTimeout(1050);
  await p.evaluate(() =>
    channel.onmessage({
      data: JSON.stringify({
        delta: "Continue where you left off.",
        type: "session.input_transcript.delta",
        start_ms: 2600,
        end_ms: 3100,
      }),
    }),
  );
  await p.getByTitle("Pause narration").waitFor();
  await p.locator('.floatingNote[data-position="context"]').waitFor();
  assert.equal(events.length, 3);
  await p.waitForTimeout(600);
  await p.evaluate(() => nowAudio.onended());
  await p.locator('.floatingNote[data-position="home"]').waitFor();
  await p.waitForFunction(()=>document.querySelector(".floatingNote").getAnimations().some(
    a=>a.effect.getKeyframes().some(k=>k.transform)));
  await overlay.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  assert.ok((await overlay.boundingBox()).x < bubble.x);
  await verifyClearBoard();
  await checkQuestion();
  await p.evaluate(() => nowAudio.onended());
  await p.locator("mark.spokenCue").first().waitFor({state:"hidden"});
  await checkQuestion();
  assert.equal(await p.locator("mark.spokenCue").count(), 0);
  // Force a trip to the header and reverse it midway through the glide.
  await overlay.evaluate(async el => {
    const board = el.closest(".board");
    const figure = el.querySelector(".floatingFigure");
    const pose = () => {
      const r = figure.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2, r.width];
    };
    const near = (a,b) => a.every((v,i) => Math.abs(v-b[i]) < 2);
    const blocker = document.createElement("div");
    blocker.className = "source";
    blocker.dataset.teacherPointer = "excerpt";
    blocker.style.cssText = "position:absolute;inset:0;opacity:0";
    const home = pose();
    board.append(blocker);
    board.dispatchEvent(new Event("scroll"));
    if (!el.hasAttribute("data-parked") || !near(home, pose())) throw Error("Jump on departure");
    for (const node of [el,figure]) {
      const a = node.getAnimations().find(a => a.effect.getKeyframes().some(k => k.transform));
      a.currentTime = a.effect.getTiming().duration / 2;
    }
    const midway = pose();
    if (near(home, midway) || midway[2] <= 46) throw Error("Missing intermediate pose");
    blocker.remove();
    board.dispatchEvent(new Event("scroll"));
    if (!near(midway, pose())) throw Error("Jump on redirection");
    await Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect.getKeyframes().some(k=>k.transform) && a.effect.getTiming().iterations===1).map(a => a.finished));
    if (!near(home, pose())) throw Error("Teacher missed home "+home+" vs "+pose());
  });
  await p.getByTitle("Previous step").click();
  await overlay.locator(".stepText").filter({hasText:"Here is the beginning."}).waitFor();
  await p.getByTitle("Next step").click();
  await overlay.locator(".stepText").filter({hasText:"Here is the ending."}).waitFor();
  // Attach two sources and a second diagram while keeping the original route.
  lesson.evidence.push({...lesson.evidence[0],id:"test",kind:"test",path:"handler.test.ts",text:"expect(accept()).toBe(202)"});
  lesson.board.push({
    id:"pipeline",type:"graph",title:"Release pipeline",revision:lesson.target.head,freshness:"current",
    evidence:["src"],steps:["Build","Test","Rollout","Stop"].map(id=>({id,node:id,label:id+" explanation",evidence:["src"]})),
    edges:[{from:"Build",to:"Test"},{from:"Test",to:"Rollout"},{from:"Test",to:"Stop"}],
    scenarios:[{name:"Release",steps:["Build","Test","Rollout"]},{name:"No tag",steps:["Build","Test","Stop"]}],
  });
  lesson.seq++;
  await emit();
  const add=p.getByLabel("Add material");
  for (const id of ["source:src","source:test","scene:pipeline"]) await add.selectOption(id);
  await p.locator(".material .mapNode").last().waitFor();
  await verifyClearBoard();
  assert.equal(await p.locator(".material .source").count(),2);
  assert.equal(await p.locator(".primaryMaterial .flowStop").count(),2);
  const params=new URL(p.url()).searchParams;
  assert.equal(params.get("materials"),"source:src,source:test,scene:pipeline");
  await p.getByLabel("Scenario").selectOption("1");
  await p.locator(".material .mapNode").last().click();
  assert.equal(await p.locator(".material .mapNode[aria-pressed=true]").innerText().then(t=>t.includes("Stop")),true);
  assert.equal(await p.locator(".primaryMaterial .flowStop[aria-pressed=true] strong").innerText(),"Queue");
  await p.waitForFunction(()=>new URL(location.href).searchParams.get("at")==="pipeline:1:2");
  await p.reload();
  assert.equal(await theme.inputValue(), "dark");
  assert.equal(await canvasColor(), dark);
  await theme.selectOption("system");
  assert.equal(await canvasColor(), light);
  await p.locator(".material .mapNode[aria-pressed=true]").filter({hasText:"Stop"}).waitFor();
  assert.equal(await p.locator(".primaryMaterial .flowStop[aria-pressed=true] strong").innerText(),"Queue");
  await p.getByRole("button",{name:"Remove handler.test.ts"}).click();
  assert.equal(await p.locator(".material .source").count(),1);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(250);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  lesson.messages.unshift(...Array.from({length:40}, (_,i)=>({
    role:"learner", id:"history-"+i, text:"Earlier question "+i, evidence:[]
  })));
  lesson.seq++;
  await emit();
  await p.locator(".conversation .message").nth(40).waitFor();
  for (const [width,height] of [[1360,900],[740,390],[390,844]]) {
    await p.setViewportSize({width,height});
    await msg.waitFor();
    assert.ok(await p.evaluate(()=>{
      const chat=document.querySelector(".conversation");
      return chat.scrollHeight>chat.clientHeight &&
        document.documentElement.scrollHeight===innerHeight && scrollY===0;
    }), "Only the conversation should scroll at "+width+"×"+height);
  }
  const browse=p.getByRole("button",{name:"Browse turns"});
  await browse.click();
  await p.locator(".turnIndex button").nth(5).click();
  await p.waitForFunction(()=>Math.abs(document.querySelector("#reply-history-5").offsetTop - document.querySelector(".conversation").scrollTop - 14)<2);
  await p.getByRole("button",{name:"Next turn", exact:true}).click();
  await p.getByRole("button",{name:"Previous turn", exact:true}).click();
  await p.waitForTimeout(550);
  assert.match(await browse.innerText(),/Turn 6 of/);
  const oldTop=await p.locator(".conversation").evaluate(el=>el.scrollTop);
  lesson.messages.push({role:"teacher",id:"new-reply",text:"Here is a new reply about `demo-cd`.",evidence:[]});
  lesson.seq++;
  await emit();
  await p.locator(".jumpLatest").filter({hasText:"New message"}).waitFor();
  assert.equal(await p.locator(".conversation").evaluate(el=>el.scrollTop),oldTop);
  await p.getByRole("button",{name:"Scroll to latest message"}).click();
  await p.waitForFunction(()=>{
    const el=document.querySelector(".conversation");
    return el.scrollHeight-el.clientHeight-el.scrollTop<2;
  });
  const chat = p.locator(".conversation");
  const atBottom = el => el.scrollHeight - el.clientHeight - el.scrollTop < 2;
  await chat.evaluate(el => {
    el.dispatchEvent(new WheelEvent("wheel",{deltaY:100,bubbles:true}));
    const cue = document.createElement("mark");
    cue.className = "spokenCue";
    el.querySelector(".message").prepend(cue);
  });
  lesson.messages.at(-1).text += " More detail.".repeat(80);
  lesson.seq++;
  await emit();
  await p.locator("#reply-new-reply").filter({hasText:"More detail"}).waitFor();
  assert.ok(await chat.evaluate(atBottom),"Stay at latest during narration and growth");
  await chat.evaluate(el => el.scrollTop -= 180);
  await p.locator(".jumpLatest").waitFor();
  const reading = await chat.evaluate(el => el.scrollTop);
  lesson.messages.at(-1).text += " New ending.";
  lesson.seq++;
  await emit();
  await p.locator(".jumpLatest").filter({hasText:"New message"}).waitFor();
  assert.equal(await chat.evaluate(el=>el.scrollTop),reading);
  await chat.evaluate(el=>el.scrollTop=el.scrollHeight);
  await p.locator(".jumpLatest").waitFor({state:"hidden"});
  lesson.messages.at(-1).text += " Following again.".repeat(10);
  lesson.seq++;
  await emit();
  await p.locator("#reply-new-reply").filter({hasText:"Following again"}).waitFor();
  assert.ok(await chat.evaluate(atBottom));
  await chat.evaluate(el=>el.querySelector("mark.spokenCue")?.remove());
  const repoLink = p.locator("#reply-new-reply a.repoLink");
  assert.equal(await repoLink.getAttribute("href"), "https://github.com/sample-org/demo-cd");
  assert.equal(await repoLink.getAttribute("target"), "_blank");
  await browse.click();
  await p.keyboard.press("Escape");
  await p.locator(".turnIndex").waitFor({state:"hidden"});
  lesson.target.mode = "Explain";
  lesson.messages.at(-1).evidence = ["src"];
  lesson.messages.at(-1).coveredTopics = ["From CI to demo-cd"];
  lesson.checks = false;
  lesson.target.track = {repositoryId:"demo-mono",trackId:"deployment-model",title:"Deployment model",topics:["PR builds","From CI to demo-cd","ArgoCD","Deploy","Test","Approve","Promote","Observe"],summary:"We covered ArgoCD.",paths:[]};
  lesson.seq++;
  await emit();
  const advance = p.getByRole("group",{name:"Lesson actions"}).getByRole("button",{name:"Continue"});
  await advance.waitFor();
  const progressPanel = p.locator(".lessonProgress:visible");
  assert.match(await progressPanel.locator(".focusSummary strong").innerText(), /From CI to demo-cd/);
  assert.match(await progressPanel.locator(".focusSummary").innerText(), /Next · PR builds/);
  await progressPanel.locator("summary").click();
  assert.match(await progressPanel.locator("li[aria-current]").innerText(), /From CI to demo-cd/);
  await progressPanel.locator("summary").click();
  await msg.fill("Keep this draft");
  const nextTurn = p.waitForRequest(r=>r.url().endsWith("/turn"));
  await advance.click();
  assert.equal((await nextTurn).postDataJSON().text,"Continue");
  assert.equal(await msg.inputValue(),"Keep this draft");
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  const topics = await progressPanel.locator("li").evaluateAll(items=>items.map(i=>i.childNodes[1].textContent));
  lesson.messages.push({id:"finish",role:"teacher",evidence:["src"],text:"Well done!",coveredTopics:topics});
  lesson.seq++;
  await emit();
  await progressPanel.locator(".celebration").waitFor();
  assert.match(await progressPanel.innerText(),/Order lifecycle/);
  await progressPanel.locator("summary").click();
  assert.match(await progressPanel.locator(".completionSummary").innerText(),/ArgoCD/);
  assert.equal(await msg.inputValue(),"Keep this draft");
  await progressPanel.getByRole("button",{name:"Next track →"}).click();
  await p.locator('button[aria-pressed=true]').filter({hasText:"Order lifecycle"}).waitFor();
  assert.equal(new URL(p.url()).searchParams.get("revision"),"head");
  await p.goBack();
  await msg.waitFor();
  assert.equal(await p.locator(".celebration").count(),0);
  await p.getByRole("button",{name:"Lesson recap"}).click();
  const recapModal = p.getByRole("dialog",{name:"recap"});
  await recapModal.locator(".recapOverview").waitFor();
  assert.equal(await recapModal.locator(".recapOverview article").count(),8);
  assert.ok(await recapModal.locator(".recapScroll").evaluate(el=>el.clientWidth===el.scrollWidth));
  await recapModal.getByRole("button",{name:"Edit notes"}).click();
  await recapModal.getByLabel("Lesson notes").fill("My draft");
  await recapModal.getByRole("button",{name:"Overview"}).click();
  await recapModal.getByRole("button",{name:"Edit notes"}).click();
  assert.equal(await recapModal.getByLabel("Lesson notes").inputValue(),"My draft");
  await recapModal.getByRole("button",{name:"Close"}).click();
  const switching = p.waitForRequest((r) => r.url().endsWith("/provider"));
  await p.getByRole("button", { name: "Lesson settings" }).click();
  await p.getByLabel("Runner", { exact: true }).selectOption("claude");
  await switching;
  await p.getByLabel("Lesson history").click();
  await p.locator(".historyRow").first().click();
  await p.getByText("Second lesson", { exact: true }).first().waitFor();
  const switched = p.waitForResponse((r) => r.url().endsWith("/provider"));
  releaseProvider();
  await switched;
  await p.waitForTimeout(100);
  assert.equal(
    await p.getByLabel("Runner", { exact: true }).inputValue(),
    "codex",
  );
  assert.equal(
    await p.evaluate(() => localStorage.getItem("teacher.lesson")),
    "beta",
  );
  assert.equal(await p.locator(".message.teacher").count(), 1);
  const linked = new URL(p.url());
  assert.equal(linked.searchParams.get("lesson"),"beta");
  assert.equal(linked.searchParams.get("tab"),"chat");
  assert.equal(linked.searchParams.has("panel"),false);
  await p.goBack();
  await p.waitForFunction(()=>localStorage.getItem("teacher.lesson")==="alpha");
  await p.goForward();
  await p.waitForFunction(()=>localStorage.getItem("teacher.lesson")==="beta");
  await p.getByText("Second lesson",{exact:true}).first().waitFor();
  await p.getByRole("button",{name:"Dev image tag"}).click();
  await p.getByRole("heading",{name:"Dev image tag"}).waitFor();
  assert.equal(new URL(p.url()).searchParams.get("report"),"report-0");
  await p.locator(".inquiry").getByText("Resume lesson").click();
  await p.locator("#tangent-report-0").waitFor();
  await p.waitForFunction(()=>document.activeElement.id==="tangent-report-0");
  assert.equal(new URL(p.url()).searchParams.has("report"),false);
  failure = 403;
  await emit();
  await p.getByText("Simulated failure").waitFor();
  assert.equal(await p.locator(".message").count(), 0);
  await p.route("**/api/pull-requests", r => {
    const merged = r.request().postDataJSON().state === "merged";
    const number = merged ? 23 : 45;
    return r.fulfill({json:[{number,title:merged?"Merged change":"Open change",
      date:"2026-03-01",files:2,missing:merged?[]:["deadbeef"],
      url:"https://github.com/test/demo-mono/pull/"+number}]});
  });
  let prSubmission;
  const fetchRequests = [];
  const approval = "a".repeat(64);
  await p.route("**/api/lessons",r=>{
    prSubmission=r.request().postDataJSON();
    fetchRequests.push(prSubmission.fetchApproval);
    if (!prSubmission.fetchApproval) return r.fulfill({status:409,json:{error:"Fetch missing commits?",fetchApproval:approval}});
    return r.fulfill({status:400,json:{error:"Captured selection"}});
  });
  await p.goto("http://127.0.0.1:49095/?setup=1&repo=demo-mono&revision=pr&track=deployment-model");
  await p.getByText(/Needs fetch/).waitFor();
  await p.getByRole("button",{name:"Recently merged"}).click();
  await p.getByRole("button",{name:/Merged change/}).click();
  assert.equal(new URL(p.url()).searchParams.get("pr"),"23");
  p.once("dialog", dialog=>dialog.dismiss());
  await p.getByRole("button",{name:"Start lesson"}).click();
  await p.waitForFunction(()=>document.querySelector(".picker .primary")?.disabled===false);
  assert.deepEqual(fetchRequests,[undefined]);
  p.once("dialog", dialog=>dialog.accept());
  await p.getByRole("button",{name:"Start lesson"}).click();
  await p.getByText("Captured selection").waitFor();
  assert.equal(prSubmission.target.pr,"https://github.com/test/demo-mono/pull/23");
  assert.equal(prSubmission.track,undefined);
  assert.deepEqual(fetchRequests,[undefined,undefined,approval]);
  await p.reload();
  await p.getByPlaceholder("PR URL or number").waitFor();
  assert.equal(await p.getByPlaceholder("PR URL or number").inputValue(),"23");
  const setupURL = p.url();
  await p.route("**/api/lessons",r=>r.fulfill({json:second}));
  const audioChoice = name => p.locator(".startAudio").getByRole("button",{name,exact:true});
  assert.equal(await audioChoice("Text").getAttribute("aria-pressed"),"true");
  await customize();
  assert.equal(await editor.getByLabel("Name").inputValue(),"Nova");
  for (const name of ["Sky", "Scarf", "Spark"])
    assert.equal(await editor.getByRole("radio",{name}).isChecked(),true);
  assert.equal(await editor.getByLabel("Voice").inputValue(),"cedar");
  await editor.getByLabel("Voice").selectOption("ash");
  await preview.click();
  assert.equal(await p.evaluate(()=>window.sample.src), "/api/voice/preview/ash");
  await saveTeacher();
  assert.deepEqual(await p.evaluate(()=>[!!window.track,window.media.length]),[false,0]);
  await p.waitForFunction(()=>window.sample?.paused);
  await audioChoice("Listen only").click();
  await p.getByRole("button",{name:"Start lesson"}).click();
  await p.waitForFunction(()=>window.media.length>0);
  assert.match(await p.evaluate(()=>window.media[0]), /&voice=ash$/);
  await p.locator(".strip strong").getByText("Nova").waitFor();
  assert.equal(await p.evaluate(()=>!!window.track),false);
  await p.goto(setupURL);
  await audioChoice("Listen only").waitFor();
  assert.equal(await audioChoice("Listen only").getAttribute("aria-pressed"),"true");
  await audioChoice("Talk").click();
  await p.getByRole("button",{name:"Start with mic"}).click();
  await p.waitForFunction(()=>window.track?.enabled && window.media.length>0);
  assert.match(await p.evaluate(()=>window.media[0]), /&voice=ash$/);
  await customize();
  await preview.click();
  assert.equal(await p.evaluate(()=>window.track.enabled), false);
  await p.evaluate(()=>window.sample.onended());
  await p.waitForFunction(()=>window.track.enabled && window.media.length===2);
  assert.equal(await p.evaluate(()=>window.media[0]===window.media[1]), true);
  assert.equal(await eyewear.inputValue(),"Browline");
  assert.ok(await mint.isChecked());
  assert.equal(await hair.inputValue(),"Long waves");
  assert.equal(await beard.inputValue(),"Beard");
  await editor.getByText("Reset to defaults").click();
  assert.equal(await eyewear.inputValue(),"Auto");
  assert.ok(await editor.getByRole("radio",{name:"Original frames"}).isChecked());
  assert.equal(await hair.inputValue(),"None");
  assert.equal(await beard.inputValue(),"None");
  await saveTeacher();
  await p.locator(".strip strong").getByText("Teacher").waitFor();
  assert.deepEqual(await p.evaluate(()=>[window.track.enabled,window.media.length]),[true,2]);
  await p.getByTitle("Replay full reply").click();
  assert.match(await p.evaluate(()=>window.media.at(-1)), /&voice=coral$/);
  await p.goto(setupURL);
  await audioChoice("Text").waitFor();
  assert.equal(await audioChoice("Text").getAttribute("aria-pressed"),"true");
  await customize();
  assert.equal(await editor.getByLabel("Name").inputValue(), "Teacher");
  assert.equal(await editor.getByLabel("Voice").inputValue(), "coral");
  for (const name of ["Sage", "Bow tie", "Round"])
    assert.equal(await editor.getByRole("radio",{name}).isChecked(), true);
  await editor.getByRole("button",{name:"Cancel"}).click();
  const library = ["basket","shipping"].map(id=>({id,version:"1.0.0",repositories:[
    {id:"store",name:"Store",system:"Commerce",checkoutPath:"/store",
      tracks:[{id:"flow",title:id+" flow",description:"Read the order.",paths:["src"],
        sources:{schemaVersion:1,investigate:[{repository:"store",paths:["src/"+id]}]}}]}
  ]}));
  await p.route("**/api/catalog",r=>r.fulfill({json:{packs:library,repositories:library[0].repositories}}));
  let captured;
  await p.route("**/api/lessons",r=>{
    captured = r.request().postDataJSON();
    return r.fulfill({status:400,json:{error:"Pack captured"}});
  });
  await p.goto("http://127.0.0.1:49095/?setup=1");
  await p.getByLabel("Cartridge").selectOption("shipping");
  await p.getByRole("button",{name:/shipping flow/}).waitFor();
  await p.getByText("Investigation sources").click();
  await p.getByText(/src\/shipping/).waitFor();
  await p.waitForURL(/pack=shipping/);
  await p.reload();
  await p.getByRole("button",{name:/shipping flow/}).waitFor();
  await p.getByRole("button",{name:"Start lesson"}).click();
  await p.getByText("Pack captured").waitFor();
  assert.deepEqual(captured.track,{repositoryId:"store",trackId:"flow",packId:"shipping"});
  assert.deepEqual(errors, []);
  console.log(
    "Chrome verified teacher customization, startup audio, PR selection, material and scenario restoration, cue alignment, recovery, draft races, PTT release, controls, seek, streamed narration, voice commands, narrow layout and access failures",
  );
} finally {
  await b.close();
}
