import { request } from "./api";
export class LessonVoice {
  private token = crypto.randomUUID();
  private pc = new RTCPeerConnection();
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private frame = 0;
  private audio = new Audio();
  private generation = 0;
  private objectUrl = "";
  private closed = false;
  private speaking = false;
  constructor(
    private id: string,
    private transcript: (text: string) => void,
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
      t.enabled = false;
      this.pc.addTrack(t, this.stream);
    }
    const channel = this.pc.createDataChannel("oai-events");
    channel.onmessage = ({ data }) => {
      try {
        const e = JSON.parse(data);
        if (
          e.type === "session.input_transcript.delta" &&
          typeof e.delta === "string"
        )
          this.transcript(e.delta);
        if (e.type === "error") this.state("Voice error · use text");
      } catch {}
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === "failed") {
        this.state("Disconnected · use text");
        this.close();
      }
    };
    this.ctx = new AudioContext();
    const analyser = this.ctx.createAnalyser();
    this.ctx.createMediaStreamSource(this.stream).connect(analyser);
    const samples = new Uint8Array(512);
    analyser.fftSize = 512;
    let loud = false;
    const update = () => {
      analyser.getByteTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((a, b) => a + ((b - 128) / 128) ** 2, 0) /
          samples.length,
      );
      this.meter(rms);
      if (rms > 0.055 && !loud) {
        this.stopSpeech();
        this.interrupt();
      }
      loud = rms > 0.035;
      this.frame = requestAnimationFrame(update);
    };
    update();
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
    this.state("Mic ready");
  }
  listen(on: boolean) {
    if (on) {
      this.stopSpeech();
      this.interrupt();
    }
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
    this.state(on ? "Listening" : "Mic ready");
  }
  stopSpeech() {
    this.generation++;
    this.audio.pause();
    this.audio.removeAttribute("src");
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = "";
    if (this.speaking) this.state("Mic ready");
    this.speaking = false;
  }
  async speak(messageId: string) {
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
      this.speaking = false;
      this.state("Mic ready");
    };
    try {
      await this.audio.play();
      this.speaking = true;
      this.state("Speaking");
    } catch {
      this.state("Playback paused");
    }
  }
  close() {
    this.closed = true;
    this.stopSpeech();
    cancelAnimationFrame(this.frame);
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ctx) void this.ctx.close();
    this.pc.close();
    void request("lessons/" + this.id + "/voice/close", {
      token: this.token,
    }).catch(() => {});
  }
}
