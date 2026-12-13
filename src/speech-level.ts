// Pull a short window of teacher audio on each rendered frame. The noise
// floor keeps breaths quiet and the square root preserves softer syllables.
export class SpeechLevel {
  private analyser: AnalyserNode;
  private samples = new Float32Array(1024);
  private source?: MediaElementAudioSourceNode;
  private opening = 0;
  private last = 0;

  constructor(private context: AudioContext) {
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = this.samples.length;
  }

  attach(audio: HTMLAudioElement) {
    this.detach();
    // A suspended context would silence native playback if we routed into it.
    if (this.context.state !== "running") return;
    try {
      const source = this.context.createMediaElementSource(audio);
      source.connect(this.context.destination);
      this.source = source;
      source.connect(this.analyser);
    } catch {
      // Browsers without media element analysis can still play the clip.
    }
  }

  read() {
    if (!this.source || this.context.state !== "running") return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let energy = 0;
    for (const sample of this.samples) energy += sample * sample;
    const rms = Math.sqrt(energy / this.samples.length);
    const target = Math.min(1, Math.sqrt(Math.max(0, rms - 0.007) * 5));
    const now = this.context.currentTime;
    const dt = Math.max(0, now - this.last);
    this.last = now;
    const duration = target > this.opening ? 0.018 : 0.042;
    this.opening += (target - this.opening) * (1 - Math.exp(-dt / duration));
    return this.opening;
  }

  detach() {
    this.source?.disconnect();
    this.source = undefined;
    this.opening = 0;
    this.last = this.context.currentTime;
  }
}
