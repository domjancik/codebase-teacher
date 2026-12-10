import { request } from "./api";
import { VoiceTurn } from "./voice-turn";
export class LessonVoice {
  private token = crypto.randomUUID();
  private pc = new RTCPeerConnection();
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private audio = new Audio();
  private generation = 0;
  private objectUrl = "";
  private closed = false;
  private speaking = false;
  private listening = true;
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
  ) {}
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
          const first = !this.turn.pending;
          const text = this.turn.append(e, performance.now());
          if (text !== undefined) {
            this.stopSpeech();
            if (first) this.interrupt();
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
    let loudFrames = 0;
    const update = () => {
      analyser.getByteTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((a, b) => a + ((b - 128) / 128) ** 2, 0) /
          samples.length,
      );
      this.meter(rms);
      if (this.listening && rms > 0.035) {
        this.turn.activity(performance.now());
        if (++loudFrames === 3) this.stopSpeech();
      } else loudFrames = 0;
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
  listen(on: boolean) {
    this.listening = on;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
    if (!this.speaking) this.state(this.idleState);
  }
  stopSpeech() {
    this.generation++;
    this.audio.pause();
    this.audio.removeAttribute("src");
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = "";
    if (this.speaking) this.state(this.idleState);
    this.speaking = false;
  }
  async speak(messageId: string) {
    if (this.closed || this.turn.pending) return;
    this.stopSpeech();
    const generation = this.generation;
    const r = await fetch("/api/lessons/" + this.id + "/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId }),
    });
    if (!r.ok) {
      if (generation === this.generation)
        this.state("Speech unavailable · use text");
      return;
    }
    const blob = await r.blob();
    if (generation !== this.generation || this.closed) return;
    this.objectUrl = URL.createObjectURL(blob);
    this.audio.src = this.objectUrl;
    this.audio.onended = () => {
      if (generation !== this.generation || this.closed) return;
      this.speaking = false;
      this.state(this.idleState);
    };
    try {
      await this.audio.play();
      if (generation !== this.generation || this.closed) return;
      this.speaking = true;
      this.state("Speaking");
    } catch {
      if (generation === this.generation && !this.closed) this.state("Playback paused");
    }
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
