import { defaultVoice, type SpeechVoice } from "../shared/speech-voices";
import { SpeechLevel } from "./speech-level";
import { acknowledgments, clipPath, fallbackChoice, isAcknowledgment } from "../shared/acknowledgments";
import { request } from "./api";
import { VoiceTurn } from "./voice-turn";
import { speechCues } from "../shared/speech";
export type SpokenCue = { messageId: string | null; index: number; text: string };
export type Playback = {
  messageId: string;
  index: number;
  paused: boolean;
  finished: boolean;
  rate: number;
};

type Narration = Playback & { cues: string[]; partial: boolean };

export function narrationCommand(input: string) {
  const words = input.toLowerCase().replace(/[^a-z’']+/g, " ").trim()
    .replace(/^please /, "").replace(/ please$/, "");
  if (/^(pause|pause (it|there|the lesson)|stop|wait|hold on)$/.test(words)) return "pause";
  if (/^(continue|resume|keep going|go on|continue (from )?where (you|we) left off)$/.test(words)) return "resume";
  if (/^(repeat|repeat that|repeat (that |the )?last (part|sentence)|say that again)$/.test(words)) return "repeat";
  if (/^(slower|slow down|(?:explain|say|repeat) that (?:more )?slowly)$/.test(words)) return "slower";
  if (/^(faster|speed up)$/.test(words)) return "faster";
}

export class LessonVoice {
  private token = crypto.randomUUID();
  private pc?: RTCPeerConnection;
  private ready = false;
  private reconnecting = false;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private recovery?: AbortController;
  private listenOnly = false;
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private output?: SpeechLevel;
  mouthOpening() {
    return this.speaking ? this.output?.read() ?? 0 : 0;
  }
  private audio?: HTMLAudioElement;
  private nextAudio?: HTMLAudioElement;
  private voice: SpeechVoice = defaultVoice;
  setVoice(voice: SpeechVoice) {
    if (voice === this.voice) return;
    this.voice = voice;
    // Let the current sentence finish. Discard the prefetched voice so
    // saving a preference never starts or resumes playback.
    if (this.nextAudio) {
      this.nextAudio.removeAttribute("src");
      this.nextAudio.load();
      this.nextAudio = undefined;
    }
  }
  private narration?: Narration;
  private rate = 1;
  private waitingForMore = false;
  private ignoredTurn?: string;
  private generation = 0;
  private acknowledgmentTimer?: ReturnType<typeof setTimeout>;
  private acknowledgmentTurn: string | null = null;
  private lastAnnounced: string | null = null;
  private decision?: AbortController;
  private closed = false;
  private speaking = false;
  private previewing = false;
  private resumeAfterPreview = false;
  private listening = true;
  private handsFree = true;
  private turn = new VoiceTurn();
  private timer?: ReturnType<typeof setInterval>;
  private get idleState() { return this.listenOnly ? "Listen only" : this.listening ? "Listening" : "Mic ready"; }
  constructor(
    private id: string,
    private transcript: (text: string) => void,
    private submit: (text: string) => void,
    private state: (s: string) => void,
    private interrupt: () => void,
    private meter: (v: number) => void,
    private highlight: (cue: SpokenCue | null) => void,
    private playbackChanged: (playback: Playback | null) => void = () => {},
  ) {}
  private get confirmInterruption() {
    return this.handsFree && this.speaking;
  }
  async open(listenOnly = false, context?: AudioContext) {
    // Unlock Web Audio during the user's click, before the network handshake.
    try {
      this.ctx = context ?? new AudioContext();
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      this.output = new SpeechLevel(this.ctx);
    } catch (error) {
      if (!listenOnly && !this.ctx) throw error;
    }
    if (listenOnly) {
      this.listenOnly = true;
      this.listening = false;
      await request("lessons/" + this.id + "/voice", { listenOnly: true, token: this.token });
      if (this.closed) {
        await request("lessons/" + this.id + "/voice/close", { token: this.token });
        return;
      }
      this.ready = true;
      this.state(this.idleState);
      return;
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    if (this.closed) {
      this.stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.ctx ??= new AudioContext();
    const analyser = this.ctx.createAnalyser();
    this.ctx.createMediaStreamSource(this.stream).connect(analyser);
    const samples = new Uint8Array(512);
    analyser.fftSize = 512;
    const update = () => {
      analyser.getByteTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((a, b) => a + ((b - 128) / 128) ** 2, 0) /
          samples.length,
      );
      this.meter(rms);
      if (this.listening && rms > 0.035) {
        this.turn.activity(performance.now(), this.confirmInterruption);
      }
    };
    await this.attach(false);
    if(this.closed)return;
    this.ready = true;
    this.state(this.idleState);
    this.timer = setInterval(() => {
      update();
      const text = this.turn.finish(performance.now());
      if (this.closed || !text) return;
      const command = narrationCommand(text);
      if (this.narration && command && (!this.narration.finished || !["pause", "resume"].includes(command))) {
        this.transcript("");
        if (command === "pause") this.pause();
        else if (command === "resume") this.resume();
        else {
          if (command === "slower") this.setRate(this.rate - 0.25);
          if (command === "faster") this.setRate(this.rate + 0.25);
          this.repeat();
        }
        return;
      }
      this.stopSpeech();
      this.interrupt();
      this.submit(text);
    }, 50);
  }
  private reconnect() {
    if (this.closed || this.listenOnly || !this.ready || this.reconnecting) return;
    clearTimeout(this.reconnectTimer);
    this.reconnecting = true;
    let attempts = 0;
    const retry = async () => {
      if (this.closed) return;
      if (!this.speaking) this.state("Reconnecting microphone…");
      try {
        const status = await this.recoverPlayback();
        if (this.closed) return;
        if (status.replaced) {
          this.close();
          this.state("Voice active elsewhere");
          return;
        }
        await this.attach(true);
        if (this.closed) return;
        this.reconnecting = false;
        if (!this.speaking) this.state(this.idleState);
      } catch {
        if (this.closed) return;
        if (++attempts < 3) {
          this.reconnectTimer = setTimeout(retry, 1000 * attempts);
        } else {
          this.reconnecting = false;
          const failed=this.pc;
          this.pc=undefined;
          failed?.close();
          this.state("Microphone offline · retrying");
          this.reconnectTimer = setTimeout(()=>this.reconnect(), 30000);
        }
      }
    };
    this.reconnectTimer = setTimeout(retry, 600);
  }
  private async recoverPlayback(signal?:AbortSignal) {
    const response=await fetch("/api/lessons/"+this.id+"/voice/recover",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({token:this.token}),
      signal:AbortSignal.any([AbortSignal.timeout(4000),...(signal?[signal]:[])])
    });
    if(!response.ok) throw Error("Could not check voice session.");
    return await response.json() as {live?:boolean;replaced?:boolean};
  }
  private async attach(recovering:boolean){
    const old=this.pc;
    const pc=this.pc=new RTCPeerConnection();
    old?.close();
    this.turn=new VoiceTurn();
    for (const t of this.stream!.getTracks()) {
      t.enabled = this.listening && !this.previewing;
      pc.addTrack(t, this.stream!);
    }
    const channel = pc.createDataChannel("oai-events");
    channel.onmessage = ({ data }) => {
      try {
        const e = JSON.parse(data);
        if (this.closed || this.pc !== pc) return;
        if (e.type === "session.closed") this.reconnect();
        if (e.type === "session.input_transcript.delta" && typeof e.delta === "string") {
          const hadFloor = this.turn.hasFloor;
          const text = this.turn.append(e, performance.now(), this.confirmInterruption);
          if (text !== undefined && this.turn.hasFloor) {
            if (!hadFloor) {
              if (this.narration) this.pause();
              else this.stopSpeech();
            }
            this.transcript(text);
          }
        }
        if (e.type === "session.delegation.created" && e.delegation?.target === "client")
          this.turn.delegation(e.offset_ms);
        if (e.type === "error") this.state("Voice error · use text");
      } catch {}
    };
    const dropped = () => {
      if (this.pc === pc) this.reconnect();
    };
    channel.onclose = dropped;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") dropped();
      if (pc.connectionState === "disconnected")
        setTimeout(()=>{ if(pc.connectionState==="disconnected") dropped(); },3500);
    };
    await pc.setLocalDescription(await pc.createOffer());
    if (pc.iceGatheringState !== "complete")
      await new Promise<void>((resolve) => {
        const done = () => {
          pc.removeEventListener("icegatheringstatechange", change);
          clearTimeout(timer);
          resolve();
        };
        const change = () => {
          if (pc.iceGatheringState === "complete") done();
        };
        const timer = setTimeout(done, 2500);
        pc.addEventListener("icegatheringstatechange", change);
      });
    if(this.closed)return;
    const result = await request("lessons/" + this.id + "/voice", {
      recovering,
      sdp: pc.localDescription!.sdp,
      token: this.token,
    });
    if (this.closed) {
      await request("lessons/" + this.id + "/voice/close", {
        token: this.token,
      });
      return;
    }
    await pc.setRemoteDescription({ type: "answer", sdp: result.sdp });
    if (!this.closed && (channel.readyState==="closed" || pc.connectionState==="failed"))
      throw Error("Microphone connection failed.");
  }
  setHandsFree(on: boolean) {
    this.handsFree = on;
    this.listen(on);
  }
  releasePushToTalk() {
    if (!this.handsFree && this.listening) this.listen(false);
  }
  listen(on: boolean) {
    this.listening = on;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on && !this.previewing));
    if (!this.speaking) this.state(this.idleState);
  }
  beginPreview() {
    this.previewing = true;
    this.stream?.getAudioTracks().forEach(t => { t.enabled = false; });
    if (this.acknowledgmentTurn) this.stopSpeech();
    this.resumeAfterPreview = !!this.narration && !this.narration.paused && !this.narration.finished;
    this.pause();
    return () => {
      if (this.closed) return;
      this.previewing = false;
      this.listen(this.listening);
      if (this.resumeAfterPreview && this.narration?.paused) this.resume();
      this.resumeAfterPreview = false;
    };
  }
  workingTurn(active: string | null, started: boolean, previous = "", input = "") {
    if (this.acknowledgmentTurn && this.acknowledgmentTurn !== active) this.stopSpeech();
    if (!started || !active || active === this.lastAnnounced || this.closed || !this.ready) return;
    this.lastAnnounced = active;
    if (this.previewing || this.audio || this.turn.hasFloor) return;
    this.acknowledgmentTurn = active;
    let choice = fallbackChoice(previous, input);
    const decision = new AbortController();
    this.decision = decision;
    void fetch("/api/lessons/" + this.id + "/voice/acknowledgment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({token: this.token, turn: active}),
      signal: decision.signal,
    }).then(async response => {
      if (!response.ok) return;
      const result = await response.json();
      if (decision.signal.aborted) return;
      if (result.live === false) this.reconnect();
      if (isAcknowledgment(result.choice)) choice = result.choice;
    }).catch(() => { /* The timer uses the local choice. */ });
    this.acknowledgmentTimer = setTimeout(() => {
      decision.abort();
      if (this.closed || this.turn.hasFloor || this.acknowledgmentTurn !== active) return;
      if (choice === "quiet") return;
      const audio = new Audio();
      audio.src = clipPath(choice);
      void this.play(audio, { messageId: null, index: 0, text: acknowledgments[choice] });
    }, 650);
  }
  private releaseAudio() {
    clearTimeout(this.retryTimer);
    this.recovery?.abort();
    this.recovery=undefined;
    this.decision?.abort();
    this.decision = undefined;
    clearTimeout(this.acknowledgmentTimer);
    this.acknowledgmentTurn = null;
    this.generation++;
    this.output?.detach();
    for (const audio of [this.audio, this.nextAudio]) {
      if (!audio) continue;
      audio.onplaying = audio.onended = audio.onerror = audio.onwaiting = audio.onpause = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    this.audio = this.nextAudio = undefined;
    this.highlight(null);
    if (this.speaking || this.narration) this.state(this.idleState);
    this.speaking = false;
  }
  stopSpeech() {
    if (this.narration?.partial) this.ignoredTurn = this.narration.messageId;
    this.releaseAudio();
    this.narration = undefined;
    this.waitingForMore = false;
    this.playbackChanged(null);
  }
  private notify() {
    if (!this.narration) return;
    const {messageId, index, paused, finished, rate} = this.narration;
    this.playbackChanged({messageId, index, paused, finished, rate});
  }
  pause() {
    const n = this.narration;
    if (!n || n.finished || n.paused) return;
    n.paused = true;
    this.audio?.pause();
    this.speaking = false;
    this.highlight(null);
    this.state(this.idleState);
    this.notify();
  }
  resume() {
    const n = this.narration;
    if (!n || this.closed || this.previewing) return;
    if (n.finished) return this.replay();
    if (!n.paused) return;
    n.paused = false;
    this.notify();
    if (this.audio) void this.startAudio(this.audio);
    else if (!this.waitingForMore) void this.seek(n.index);
  }
  replay() {
    return this.seek(0);
  }
  repeat() {
    if (this.narration) return this.seek(this.narration.index);
  }
  setRate(rate: number) {
    this.rate = Math.min(2, Math.max(0.5, rate));
    if (this.audio) this.audio.playbackRate = this.rate;
    if (this.narration) this.narration.rate = this.rate;
    this.notify();
  }
  async speak(messageId: string, markdown: string, index = 0, partial = false) {
    // An SSE update can arrive during microphone permission or SDP setup.
    // The connect handler picks up the latest snapshot once speech is authorized.
    if (this.closed || !this.ready || this.turn.hasFloor) return;
    const cues = speechCues(markdown);
    if (!cues[index]) return;
    this.stopSpeech();
    this.ignoredTurn = undefined;
    this.narration = {messageId, cues, index, rate: this.rate, paused: false, finished: false, partial};
    return this.seek(index);
  }
  // The server publishes cumulative, validated paragraphs. Keep the current
  // audio element alive when the final answer extends an already spoken prefix.
  follow(messageId: string, text: string, partial: boolean) {
    if (this.closed || this.ignoredTurn === messageId) return;
    const n = this.narration;
    if (!n || n.messageId !== messageId) {
      void this.speak(messageId, text, 0, partial);
      return;
    }
    const cues = speechCues(text);
    if (n.cues.some((cue, i) => cue !== cues[i])) {
      this.stopSpeech();
      if (!partial) void this.speak(messageId, text);
      return;
    }
    n.cues = cues;
    n.partial = partial;
    if (this.waitingForMore) {
      if (n.index + 1 < cues.length) {
        this.waitingForMore = false;
        n.index++;
        if (!n.paused && !this.turn.hasFloor) void this.seek(n.index);
        else this.notify();
      } else if (!partial) this.finish();
    } else if (this.audio && !this.nextAudio && cues[n.index + 1]) {
      this.nextAudio = this.prepare(messageId, n.index + 1);
    }
  }
  cancelPartialUnless(id?: string) {
    if (this.narration?.partial && this.narration.messageId !== id) this.stopSpeech();
  }
  restore(messageId: string, markdown: string, saved: Playback) {
    const cues = speechCues(markdown);
    if (this.closed || this.narration || messageId !== saved.messageId || !cues[saved.index]) return;
    this.narration = {...saved, cues, partial: false};
    this.notify();
  }
  private prepare(messageId: string, index: number) {
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = "/api/lessons/" + this.id + "/speech/" + encodeURIComponent(messageId)
      + "/" + index + "?session=" + encodeURIComponent(this.token) + "&voice=" + this.voice;
    return audio;
  }
  private seek(index: number) {
    const n = this.narration;
    if (!n || !n.cues[index] || this.closed) return;
    this.releaseAudio();
    this.waitingForMore = false;
    n.index = index;
    if (this.previewing) {
      this.resumeAfterPreview = true;
      n.paused = true;
      n.finished = false;
      this.notify();
      return;
    }
    n.paused = n.finished = false;
    this.notify();
    return this.play(this.prepare(n.messageId, index), {messageId: n.messageId, index, text: n.cues[index]});
  }
  private finish() {
    this.releaseAudio();
    this.waitingForMore = false;
    if (this.narration) {
      this.narration.finished = true;
      this.narration.paused = false;
      this.notify();
    }
  }
  private async startAudio(audio: HTMLAudioElement, blocked?:()=>void) {
    if (this.ctx?.state === "suspended") void this.ctx.resume().catch(() => {});
    audio.playbackRate = this.rate;
    try { await audio.play(); } catch (error) {
      if(this.audio !== audio || this.narration?.paused)return;
      if(blocked && (error as Error)?.name==="NotAllowedError") blocked();
      else audio.onerror?.call(audio, new Event("error"));
    }
  }
  private play(audio: HTMLAudioElement, cue: SpokenCue, attempt=0) {
    const generation = this.generation;
    const current = () => generation === this.generation && this.audio === audio;
    this.output?.attach(audio);
    this.audio = audio;
    this.nextAudio = undefined;
    audio.onplaying = () => {
      if (!current() || this.narration?.paused) return;
      this.speaking = true;
      this.state("Speaking");
      this.highlight(cue);
      const n = this.narration;
      if (n && n.cues[cue.index + 1] && !this.nextAudio)
        this.nextAudio = this.prepare(n.messageId, cue.index + 1);
    };
    audio.onwaiting = audio.onpause = () => {
      if (!current()) return;
      this.speaking = false;
      this.highlight(null);
      this.state(this.idleState);
    };
    audio.onended = () => {
      if (!current()) return;
      this.highlight(null);
      this.speaking = false;
      const n = this.narration;
      if (!n) {
        this.stopSpeech();
        this.state(this.idleState);
      } else if (n.index + 1 < n.cues.length) {
        const index = ++n.index;
        this.notify();
        void this.play(this.nextAudio ?? this.prepare(n.messageId, index),
          {messageId: n.messageId, index, text: n.cues[index]});
      } else {
        this.state(this.idleState);
        if (n.partial) {
          this.waitingForMore = true;
          this.releaseAudio();
        } else this.finish();
      }
    };
    const failed = (blocked=false) => {
      if (!current()) return;
      const n=this.narration;
      if (!n || cue.messageId===null) {
        this.stopSpeech();
        this.state(this.idleState);
        return;
      }
      const paused=n.paused;
      this.releaseAudio();
      if(paused || attempt>=2 || blocked) {
        n.paused=true;
        this.notify();
        this.state("Audio paused · press play to retry");
        return;
      }
      const recovery=this.recovery=new AbortController();
      this.state("Retrying audio…");
      const valid=()=>!this.closed && !recovery.signal.aborted && this.narration===n && !n.paused;
      this.retryTimer=setTimeout(async()=>{
        if(!valid())return;
        const status=await this.recoverPlayback(recovery.signal).catch(()=>undefined);
        if(!valid())return;
        if(status?.replaced){
          this.close();
          this.state("Voice active elsewhere");
          return;
        }
        if(status?.live===false)this.reconnect();
        const fresh=this.prepare(n.messageId,n.index);
        fresh.src+="&retry="+(attempt+1);
        void this.play(fresh,cue,attempt+1);
      },attempt===0?350:1400);
    };
    audio.onerror=()=>failed();
    return this.startAudio(audio,()=>failed(true));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.reconnectTimer);
    this.stopSpeech();
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ctx) void this.ctx.close();
    this.pc?.close();
    void request("lessons/" + this.id + "/voice/close", {
      token: this.token,
    }).catch(() => {});
  }
}
