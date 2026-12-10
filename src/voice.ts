import { request } from "./api";
import { VoiceTurn } from "./voice-turn";
import { speechCues } from "../shared/speech";
const acknowledgments = [
  { text: "Looking into that.", src: "/voice/looking-into-that.mp3" },
  { text: "Let me check.", src: "/voice/let-me-check.mp3" },
];
export type SpokenCue = { messageId: string | null; index: number; text: string };
export class LessonVoice {
  private token = crypto.randomUUID();
  private pc = new RTCPeerConnection();
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private audio?: HTMLAudioElement;
  private nextAudio?: HTMLAudioElement;
  private generation = 0;
  private acknowledgmentTimer?: ReturnType<typeof setTimeout>;
  private acknowledgmentTurn: string | null = null;
  private lastAnnounced: string | null = null;
  private nextClip = 0;
  private closed = false;
  private speaking = false;
  private listening = true;
  private handsFree = true;
  private turn = new VoiceTurn();
  private timer?: ReturnType<typeof setInterval>;
  private get idleState() { return this.listening ? "Listening" : "Mic ready"; }
  constructor(
    private id: string,
    private transcript: (text: string) => void,
    private submit: (text: string) => void,
    private state: (s: string) => void,
    private interrupt: () => void,
    private meter: (v: number) => void,
    private highlight: (cue: SpokenCue | null) => void,
    private teacherWorking: () => boolean = () => false,
  ) {}
  private get confirmInterruption() {
    return this.handsFree && (!!this.audio || this.teacherWorking());
  }
  async open() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    if (this.closed) {
      this.stream.getTracks().forEach((t) => t.stop());
      return;
    }
    for (const t of this.stream.getTracks()) {
      t.enabled = this.listening;
      this.pc.addTrack(t, this.stream);
    }
    const channel = this.pc.createDataChannel("oai-events");
    channel.onmessage = ({ data }) => {
      try {
        const e = JSON.parse(data);
        if (this.closed) return;
        if (e.type === "session.input_transcript.delta" && typeof e.delta === "string") {
          const hadFloor = this.turn.hasFloor;
          const text = this.turn.append(e, performance.now(), this.confirmInterruption);
          if (text !== undefined && this.turn.hasFloor) {
            if (!hadFloor) {
              this.stopSpeech();
              this.interrupt();
            }
            this.transcript(text);
          }
        }
        if (e.type === "session.delegation.created" && e.delegation?.target === "client")
          this.turn.delegation(e.offset_ms);
        if (e.type === "error") this.state("Voice error · use text");
      } catch {}
    };
    this.pc.onconnectionstatechange = () => {
      if (!this.closed && this.pc.connectionState === "failed") {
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
    await this.pc.setLocalDescription(await this.pc.createOffer());
    if (this.pc.iceGatheringState !== "complete")
      await new Promise<void>((resolve) => {
        const done = () => {
          this.pc.removeEventListener("icegatheringstatechange", change);
          clearTimeout(timer);
          resolve();
        };
        const change = () => {
          if (this.pc.iceGatheringState === "complete") done();
        };
        const timer = setTimeout(done, 2500);
        this.pc.addEventListener("icegatheringstatechange", change);
      });
    const result = await request("lessons/" + this.id + "/voice", {
      sdp: this.pc.localDescription!.sdp,
      token: this.token,
    });
    if (this.closed) {
      await request("lessons/" + this.id + "/voice/close", {
        token: this.token,
      });
      return;
    }
    await this.pc.setRemoteDescription({ type: "answer", sdp: result.sdp });
    if (this.closed) return;
    this.state(this.idleState);
    this.timer = setInterval(() => {
      update();
      const text = this.turn.finish(performance.now());
      if (!this.closed && text) this.submit(text);
    }, 50);
  }
  setHandsFree(on: boolean) {
    this.handsFree = on;
    this.listen(on);
  }
  listen(on: boolean) {
    this.listening = on;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
    if (!this.speaking) this.state(this.idleState);
  }
  workingTurn(active: string | null, started: boolean) {
    if (this.acknowledgmentTurn && this.acknowledgmentTurn !== active) this.stopSpeech();
    if (!started || !active || active === this.lastAnnounced || this.closed || !this.pc.remoteDescription) return;
    this.lastAnnounced = active;
    if (this.audio || this.turn.hasFloor) return;
    this.acknowledgmentTurn = active;
    this.acknowledgmentTimer = setTimeout(() => {
      if (this.closed || this.turn.hasFloor || this.acknowledgmentTurn !== active) return;
      const clip = acknowledgments[this.nextClip];
      this.nextClip = (this.nextClip + 1) % acknowledgments.length;
      void this.playCues(null, [clip.text], () => clip.src);
    }, 650);
  }
  stopSpeech() {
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
  async speak(messageId: string, markdown: string) {
    if (this.closed || this.turn.hasFloor) return;
    this.stopSpeech();
    return this.playCues(messageId, speechCues(markdown), index =>
      "/api/lessons/" + this.id + "/speech/" + encodeURIComponent(messageId)
        + "/" + index + "?session=" + encodeURIComponent(this.token));
  }
  private async playCues(messageId: string | null, cues: string[], source: (index: number) => string) {
    const generation = this.generation;
    if (!cues.length) return;
    const prepare = (index: number) => {
      const audio = new Audio();
      audio.preload = "auto";
      audio.src = source(index);
      return audio;
    };
    const play = async (index: number, audio: HTMLAudioElement) => {
      const current = () => generation === this.generation && this.audio === audio;
      this.audio = audio;
      this.nextAudio = undefined;
      audio.onplaying = () => {
        if (!current()) return;
        this.speaking = true;
        this.state("Speaking");
        this.highlight({ messageId, index, text: cues[index] });
        if (index + 1 < cues.length && !this.nextAudio) this.nextAudio = prepare(index + 1);
      };
      audio.onwaiting = audio.onpause = () => {
        if (current()) this.highlight(null);
      };
      audio.onended = () => {
        if (!current()) return;
        this.highlight(null);
        if (index + 1 < cues.length) {
          void play(index + 1, this.nextAudio ?? prepare(index + 1));
        } else {
          this.stopSpeech();
        }
      };
      const failed = () => {
        if (!current()) return;
        this.stopSpeech();
        if (messageId !== null) this.state("Speech unavailable · use text");
      };
      audio.onerror = failed;
      try { await audio.play(); } catch { failed(); }
    };
    await play(0, prepare(0));
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    this.stopSpeech();
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ctx) void this.ctx.close();
    this.pc.close();
    void request("lessons/" + this.id + "/voice/close", {
      token: this.token,
    }).catch(() => {});
  }
}
