import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

// A single clip with a silent middle tests movement inside one spoken cue.
const rate = 24000;
const pcm = Buffer.alloc(rate * 3 * 2);
for (let i = 0; i < rate * 3; i++) {
  if (i < rate || i >= 2 * rate)
    pcm.writeInt16LE(Math.round(5500 * Math.sin(2 * Math.PI * 220 * i / rate)), i * 2);
}
const header = Buffer.alloc(44);
header.write("RIFF");
header.writeUInt32LE(36 + pcm.length, 4);
header.write("WAVEfmt ", 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(1, 22);
header.writeUInt32LE(rate, 24);
header.writeUInt32LE(rate * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write("data", 36);
header.writeUInt32LE(pcm.length, 40);
const clip = Buffer.concat([header, pcm]);

const browser = await chromium.launch({channel:"chrome", args:["--enable-unsafe-swiftshader"]});
try {
  for (const [flat, mic] of [[false,false],[true,false],[false,true]]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", r => {
      const path = new URL(r.request().url()).pathname;
      if (!path.startsWith("/api/"))
        return r.fulfill({path:"dist" + (path === "/" ? "/index.html" : path)});
      if (path.endsWith("/config")) return r.fulfill({json:{voice:true,provider:"codex",target:{checkoutPath:null}}});
      if (path.endsWith("/open")) return r.fulfill({json:{
        id:"audio",target:{mode:"Teach-back",repo:"test",head:"abc",input:{}},
        messages:[{id:"one",role:"teacher",text:"A single sentence.",evidence:[]}],
        board:[],evidence:[],metrics:{},provider:"codex",seq:1,card:{},state:"listening",
      }});
      if (path.includes("/speech/")) return r.fulfill({contentType:"audio/wav",body:clip});
      return r.fulfill({json:{}});
    });
    await page.addInitScript(({flat, mic}) => {
      if (flat || mic) localStorage.setItem("teacher.preferences.v1", JSON.stringify({
        color: "Lilac", outfit: "Varsity", face: "Pixel", voice: "marin",
      }));
      if (mic) {
        navigator.mediaDevices.getUserMedia = async () => {
          const ctx = new AudioContext();
          const stream = ctx.createMediaStreamDestination();
          const tone = ctx.createOscillator();
          tone.connect(stream);
          tone.start();
          return stream.stream;
        };
        window.RTCPeerConnection = class {
          iceGatheringState = "complete";
          localDescription = {sdp:"offer"};
          createDataChannel() { return {}; }
          addTrack() {}
          createOffer() {}
          setLocalDescription() {}
          setRemoteDescription() {}
          close() {}
        };
      }
      window.EventSource = class { close() {} };
      window.Audio = class extends Audio {
        play() { window.clip = this; return super.play(); }
      };
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type,...args) {
        return flat && type.includes("webgl") ? null : get.call(this,type,...args);
      };
      const ellipse = CanvasRenderingContext2D.prototype.ellipse;
      CanvasRenderingContext2D.prototype.ellipse = function(x,y,rx,ry,...args) {
        if (x === 256 && y === 268) window.lastOpen = performance.now();
        return ellipse.call(this,x,y,rx,ry,...args);
      };
      window.openMouth = () => flat
        ? Number(document.querySelector(".teacherFigure").style.getPropertyValue("--mouth-open")) > 0.2
        : performance.now() - window.lastOpen < 130;
    },{flat,mic});
    await page.goto("http://127.0.0.1:49095/?lesson=audio");
    await page.waitForSelector(flat ? ".teacherFigure svg" : ".teacherFigure canvas[width]");
    await page.getByTitle(mic ? "Connect microphone" : "Listen only").click();
    await page.waitForFunction(()=>window.clip?.currentTime < 1 && openMouth());
    await page.getByTitle("Pause narration").click();
    await page.waitForFunction(()=>clip.paused && !openMouth());
    await page.getByTitle("Resume narration").click();
    await page.waitForFunction(()=>clip.currentTime > 1.5 && clip.currentTime < 2 && !openMouth());
    await page.waitForFunction(()=>clip.currentTime > 2 && openMouth());
    await page.getByTitle("Replay full reply").waitFor();
    await page.waitForFunction(()=>!clip.hasAttribute("src") && !openMouth());
    assert.deepEqual(errors,[]);
    console.log(flat ? "SVG" : "3D", mic ? "mic" : "listen only", "verified playback, pause, silence and finish");
    await page.close();
  }
} finally {
  await browser.close();
}
