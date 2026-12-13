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
  private listenOnly = false;
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private audio?: HTMLAudioElement;
  private nextAudio?: HTMLAudioElement;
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
  async open(listenOnly = false) {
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
    const pc = this.pc = new RTCPeerConnection();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    if (this.closed) {
      this.stream.getTracks().forEach((t) => t.stop());
      return;
    }
    for (const t of this.stream.getTracks()) {
      t.enabled = this.listening;
      pc.addTrack(t, this.stream);
    }
    const channel = pc.createDataChannel("oai-events");
    channel.onmessage = ({ data }) => {
      try {
        const e = JSON.parse(data);
        if (this.closed) return;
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
    pc.onconnectionstatechange = () => {
      if (!this.closed && pc.connectionState === "failed") {
        this.state("Disconnected · use text");
        this.close();
      }
    };
    this.ctx = new AudioContext();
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
    const result = await request("lessons/" + this.id + "/voice", {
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
    if (this.closed) return;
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
  setHandsFree(on: boolean) {
    this.handsFree = on;
    this.listen(on);
  }
  releasePushToTalk() {
    if (!this.handsFree && this.listening) this.listen(false);
  }
  listen(on: boolean) {
    this.listening = on;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
    if (!this.speaking) this.state(this.idleState);
  }
  workingTurn(active: string | null, started: boolean, previous = "", input = "") {
    if (this.acknowledgmentTurn && this.acknowledgmentTurn !== active) this.stopSpeech();
    if (!started || !active || active === this.lastAnnounced || this.closed || !this.ready) return;
    this.lastAnnounced = active;
    if (this.audio || this.turn.hasFloor) return;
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
      if (!decision.signal.aborted && isAcknowledgment(result.choice)) choice = result.choice;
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
    this.decision?.abort();
    this.decision = undefined;
    clearTimeout(this.acknowledgmentTimer);
    this.acknowledgmentTurn = null;
    this.generation++;
    for (const audio of [this.audio, this.nextAudio]) {
      if (!audio) continue;
      audio.onplaying = audio.onended = audio.onerror = audio.onwaiting = audio.onpause = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    this.audio = this.nextAudio = undefined;
    this.highlight(null);
    if (this.speaking) this.state(this.idleState);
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
    if (!n || this.closed) return;
    if (n.finished) return this.seek(0);
    if (!n.paused) return;
    n.paused = false;
    this.notify();
    if (this.audio) void this.startAudio(this.audio);
    else if (!this.waitingForMore) void this.seek(n.index);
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
      + "/" + index + "?session=" + encodeURIComponent(this.token);
    return audio;
  }
  private seek(index: number) {
    const n = this.narration;
    if (!n || !n.cues[index] || this.closed) return;
    this.releaseAudio();
    this.waitingForMore = false;
    n.index = index;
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
  private async startAudio(audio: HTMLAudioElement) {
    audio.playbackRate = this.rate;
    try { await audio.play(); } catch (error) {
      if (this.audio === audio && !this.narration?.paused && (error as Error)?.name !== "AbortError")
        audio.onerror?.call(audio, new Event("error"));
    }
  }
  private play(audio: HTMLAudioElement, cue: SpokenCue) {
    const generation = this.generation;
    const current = () => generation === this.generation && this.audio === audio;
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
    audio.onerror = () => {
      if (!current()) return;
      this.stopSpeech();
      if (cue.messageId !== null) this.state("Speech unavailable · use text");
    };
    return this.startAudio(audio);
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    this.stopSpeech();
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ctx) void this.ctx.close();
    this.pc?.close();
    void request("lessons/" + this.id + "/voice/close", {
      token: this.token,
    }).catch(() => {});
  }
}
