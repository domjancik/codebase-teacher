import { acknowledgments } from "../shared/acknowledgments";
// Operator-invoked live smoke. Uses a disposable checkout and a synthetic microphone.
import { chromium } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fixture } from "./fixture";
const listenOnly = process.env.LISTEN_ONLY === "1";
const temp = mkdtempSync(path.join(tmpdir(), "teacher-browser-")),
  f = fixture(),
  port = 45291,
  url = "http://127.0.0.1:" + port;
const configPath = path.join(temp, "config.json");
writeFileSync(
  configPath,
  JSON.stringify({
    unblocked: { serverName: "teacher-fixture-no-external-context" },
  }),
);
const proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
  env: {
    ...process.env,
    PORT: String(port),
    TEACHER_DATA_DIR: temp,
    TEACHER_CONFIG: configPath,
  },
  stdio: "ignore",
});
let browser;
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url + "/api/config")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",

    ],
  });
  const ctx = await browser.newContext({
      permissions: ["microphone"],
      viewport: { width: 1360, height: 900 },
    }),
    p = await ctx.newPage();
  p.on("response", r => {
    if (new URL(r.url()).pathname.includes("/speech/") && r.status() >= 400)
      console.log("Speech stream failed:", r.status(), new URL(r.url()).pathname);
  });
  p.on("pageerror", (e) => console.log("Browser error:", e.message));
  await p.addInitScript(() => {
    const create = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      const channel = create.apply(this, args);
      channel.addEventListener("message", ({ data }) => {
        const event = JSON.parse(data);
        if (
          event.type === "session.delegation.created" &&
          event.delegation?.target === "client"
        )
          document.documentElement.dataset.clientDelegation = "received";
      });
      return channel;
    };
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () {
      const wasPlaying = !this.paused && !this.ended;
      pause.call(this);
      // load() releases the interrupted stream and can discard the queued DOM pause event.
      if (wasPlaying && this.paused)
        document.documentElement.dataset.playerPaused = "true";
    };
  });
  if (!listenOnly && process.env.MIC_WAV) {
    // Feed the recording into a real outgoing WebRTC track while the teacher is speaking.
    await p.addInitScript((wav) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        const destination = ctx.createMediaStreamDestination();
        const bytes = Uint8Array.from(atob(wav), c => c.charCodeAt(0));
        const buffer = await ctx.decodeAudioData(bytes.buffer);
        window.addEventListener("test-noise", () => {
          const tone = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0.18;
          tone.connect(gain).connect(destination);
          tone.start();
          tone.stop(ctx.currentTime + 0.35);
        });
        window.addEventListener("test-utterance", () => {
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(destination);
          source.start();
        });
        await ctx.resume();
        return destination.stream;
      };
    }, readFileSync(process.env.MIC_WAV).toString("base64"));
  }
  await p.goto(url);
  await p.getByRole("heading", { name: "Choose your target." }).waitFor();
  // The picker defaults to the catalog (demo-mono); the smoke uses a disposable
  // custom checkout with explicit refs instead.
  await p.getByLabel("Repository").selectOption("__custom__");
  await p.getByLabel("Local checkout").fill(f.dir);
  await p.getByRole("button", { name: "Pull request" }).click();
  await p.getByRole("button", { name: "Explicit Git refs" }).click();
  await p.getByLabel("Base ref").fill(f.base);
  await p.getByLabel("Head ref").fill("HEAD");
  await p.getByRole("button", { name: /Teach-back Test/ }).click();
  await p.getByRole("button", { name: "Start lesson" }).click();
  await p
    .getByText(/Describe dispatch in your own words/)
    .first()
    .waitFor();
  console.log("Pinned target and proactive teach-back verified");
  if (listenOnly) {
    await ctx.clearPermissions();
    await p.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        document.documentElement.dataset.micRequested = "yes";
        throw Error("Microphone blocked");
      };
    });
  }
  await p.getByTitle(listenOnly ? "Listen only" : "Connect microphone").click();
  await p
    .getByText("Speaking", { exact: true })
    .first()
    .waitFor({ timeout: 45000 });
  const marked = p.locator(".teacherReply mark.spokenCue");
  await marked.filter({hasText: "Describe dispatch in your own words."}).waitFor();
  if (!listenOnly && process.env.MIC_WAV) await p.evaluate(() => window.dispatchEvent(new Event("test-noise")));
  await marked.filter({hasText: "What changes for the caller?"}).waitFor({timeout: 20000});
  if (!(await p.locator(".captions").innerText()).includes("What changes for the caller?"))
    throw Error("Caption and spoken sentence differ.");
  console.log(listenOnly ? "Listen-only playback verified" : "WebRTC playback, advancing sentence highlights and synchronized captions verified");

  if (!listenOnly && process.env.MIC_WAV) {
    if (!(await p.getByLabel("Hands-free").isChecked()))
      throw Error("Voice did not start in hands-free mode.");
    // Replay from the beginning. The short final question can finish before
    // a confirmed transcript reaches Chrome on a live WebRTC session.
    await p.getByTitle("Disconnect microphone").click();
    await p.getByTitle("Connect microphone").click();
    await p.locator('.teacherReply [data-sentence="0"]').first().click({timeout: 45000});
    await marked.filter({hasText: "Describe dispatch in your own words."}).waitFor({ timeout: 45000 });
    for (let i = 1; i <= 2; i++) {
      await p.evaluate(() => {
        delete document.documentElement.dataset.playerPaused;
        window.dispatchEvent(new Event("test-utterance"));
      });
      await p.waitForFunction(() => document.documentElement.dataset.playerPaused === "true");
      await marked.first().waitFor({state: "hidden"});
      await p.waitForFunction(n => document.querySelectorAll(".message.learner").length === n,
        i, { timeout: 45000 });
      await p.locator(".captions").filter({hasText: new RegExp("^(" + Object.values(acknowledgments).filter(Boolean).join("|") + ")$")})
        .waitFor({timeout:10000});
      await p.waitForFunction(n => document.querySelectorAll(".message.teacher:not([data-partial])").length === n + 1,
        i, { timeout: 175000 });
      await p.getByText("Speaking", {exact:true}).first().waitFor({ timeout: 45000 }).catch(async (error) => {
        console.log("Voice state at timeout:", await p.locator(".presence .status").first().innerText());
        throw error;
      });
    }
    if (process.env.EXPECT_DELEGATION === "1")
      await p.waitForFunction(() => document.documentElement.dataset.clientDelegation === "received");
    console.log("Two automatically submitted spoken turns, interrupted playback and two spoken replies verified");
  }
  if (!listenOnly) await p.getByTitle("Disconnect microphone").click();
  const priorTeachers = await p.locator(".message.teacher").count();
  await p
    .getByLabel("Message to teacher")
    .fill("The handler waits until the worker writes the record.");
  await p.getByLabel("Message to teacher").press("Enter");
  await p.waitForFunction(
    (n) => document.querySelectorAll(".message.teacher:not([data-partial])").length > n,
    priorTeachers,
    { timeout: 170000 },
  );
  const state = await p.evaluate(
    async () =>
      await (
        await fetch("/api/lessons/" + localStorage.getItem("teacher.lesson"))
      ).json(),
  );
  console.log(
    JSON.stringify({
      state: state.state,
      scene: state.board[0]?.type,
      assessment: state.messages.at(-1).assessments,
      feedback: state.messages.at(-1).text,
    }),
  );
  if (
    state.state === "error" ||
    !state.board.length ||
    !state.messages
      .at(-1)
      .assessments?.some(
        (a: any) => a.status === "conflicting" && a.evidence.length,
      )
  )
    throw Error("Missing sourced correction.");
  if (listenOnly) {
    await p.locator(".message.teacher").last().locator("mark.spokenCue").waitFor({timeout:30000});
    if (await p.evaluate(() => document.documentElement.dataset.micRequested))
      throw Error("Listen-only mode requested microphone access.");
    await p.getByTitle("Stop listening").click();
    console.log("Typed answer received spoken feedback with microphone blocked");
  }
  await p.reload();
  await p.getByRole("button", { name: "Lesson recap" }).click();
  await p.getByRole("button", {name: "Edit notes"}).click();
  await p.getByLabel("Lesson notes").waitFor();
  console.log("Resume and recap verified");
} finally {
  await browser?.close();
  proc.kill();
  rmSync(temp, { recursive: true, force: true });
  rmSync(f.dir, { recursive: true, force: true });
}
