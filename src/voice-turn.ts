const backchannels = [
  "got it", "i see", "that makes sense", "makes sense", "that's right",
  "all right", "sounds good", "uh huh", "mm hmm", "thank you",
];
const backchannelPattern = new RegExp("\\b(?:" + backchannels.join("|") + ")\\b", "gu");
const filler = /\b(?:okay|ok|yeah|yep|yes|right|sure|oh|ah+|uh+|um+|h+m+|m+h*m*|huh)\b/giu;
const requestToPause = /^(?:stop|pause|wait|hold on|hang on|one sec(?:ond)?|go back|slow down|slower|faster|repeat|why|how)\b/iu;

function spokenWords(text: string) {
  return text.replace(/\[[^\]]*(?:\]|$)|\([^)]*(?:\)|$)/g, " ")
    .toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{M}\p{N}']+/gu, " ").trim();
}

function takesFloorDuringSpeech(words: string) {
  const content = words.replace(backchannelPattern, " ").replace(filler, " ").trim().replace(/\s+/g, " ");
  // A delta can end in the middle of "got it" or "that makes sense".
  if (!content || backchannels.some(phrase => phrase.startsWith(content))) return false;
  return requestToPause.test(content) || content.includes(" ");
}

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
  private overlap = false;
  private startedDuringTeacherTurn = false;
  private claimed = false;
  private seen = new Set<string>();

  activity(now: number, teacherActive = false) {
    if (now - this.lastSpeech > 300) this.startedDuringTeacherTurn = teacherActive;
    this.lastSpeech = now;
  }

  get hasFloor() { return this.claimed; }

  delegation(offset: number) {
    if (Number.isFinite(offset) && offset > this.committedMs)
      this.delegatedAt = Math.max(this.delegatedAt, offset);
  }

  append(event: { event_id?: string; delta: string; start_ms: number; end_ms: number }, now: number, teacherActive = false) {
    if (!event.delta || event.end_ms <= this.committedMs) return;
    if (event.event_id && this.seen.has(event.event_id)) return;
    if (event.event_id) {
      this.seen.add(event.event_id);
      if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
    }
    // Transcription can arrive after the overlapping audio has ended.
    const overSpeech = teacherActive || (this.startedDuringTeacherTurn && now - this.lastSpeech < 1500);
    if (this.overlap && !this.claimed && !overSpeech && event.start_ms > this.endMs + 300) {
      // A separate, short answer after the teacher finished belongs to the learner.
      this.committedMs = this.endMs;
      this.text = "";
      this.startMs = Infinity;
    }
    if (!this.pending) this.overlap = overSpeech;
    this.text += event.delta;
    this.startMs = Math.min(this.startMs, event.start_ms);
    this.endMs = Math.max(this.endMs, event.end_ms);
    this.lastDelta = now;
    if (!this.claimed) {
      const words = spokenWords(this.text);
      this.claimed = this.overlap ? takesFloorDuringSpeech(words) : !!words;
    }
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
    const text = this.claimed ? this.text.trim() : undefined;
    this.committedMs = this.endMs;
    this.text = "";
    this.overlap = false;
    this.claimed = false;
    this.startedDuringTeacherTurn = false;
    this.lastSpeech = -Infinity;
    this.startMs = Infinity;
    this.delegatedAt = -Infinity;
    return text;
  }
}
