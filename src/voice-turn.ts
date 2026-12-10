// GPT-Live sends transcript fragments and delegation events independently.
// Use microphone activity and transcript timing together before handing off a turn.
export class VoiceTurn {
  private text = "";
  private lastSpeech = -Infinity;
  private lastDelta = -Infinity;
  private startMs = Infinity;
  private endMs = -Infinity;
  private committedMs = -Infinity;
  private delegatedAt = -Infinity;
  private seen = new Set<string>();

  activity(now: number) { this.lastSpeech = now; }

  delegation(offset: number) {
    if (Number.isFinite(offset) && offset > this.committedMs)
      this.delegatedAt = Math.max(this.delegatedAt, offset);
  }

  append(event: { event_id?: string; delta: string; start_ms: number; end_ms: number }, now: number) {
    if (!event.delta || event.end_ms <= this.committedMs) return;
    if (event.event_id && this.seen.has(event.event_id)) return;
    if (event.event_id) {
      this.seen.add(event.event_id);
      if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
    }
    this.text += event.delta;
    this.startMs = Math.min(this.startMs, event.start_ms);
    this.endMs = Math.max(this.endMs, event.end_ms);
    this.lastDelta = now;
    return this.text;
  }

  get pending() { return !!this.text.trim(); }

  finish(now: number) {
    // A provider handoff shortens the pause. Ordinary conversational answers
    // can arrive without a delegation, so also support a longer natural pause.
    const pause = this.delegatedAt >= this.startMs ? 1000 : 1900;
    // Once the handoff covers the last fragment, count the silence the mic
    // already measured while transcription was in flight.
    const settled = this.delegatedAt >= this.endMs && Number.isFinite(this.lastSpeech) ? 350 : pause;
    if (!this.pending || now - this.lastSpeech < pause || now - this.lastDelta < settled)
      return;
    const text = this.text.trim();
    this.committedMs = this.endMs;
    this.text = "";
    this.lastSpeech = -Infinity;
    this.startMs = Infinity;
    this.delegatedAt = -Infinity;
    return text;
  }
}
