import { diagramStops } from "../shared/walkthrough";
import { speechCues } from "../shared/speech";
import type { BoardScene, EvidenceRef, Message } from "../shared/types";

export type PointerTarget = {
  stepId?: string;
  flowIndex?: number;
  source?:string;
  quotes?:string[];
  evidence: string[];
  literals: string[];
};

// The runner joins assessments, claims and the follow-up with blank lines.
// Match complete blocks so a question repeating a claim cannot inherit its pointer.
export function pointerTrack(message: Message, scene: BoardScene, evidence: EvidenceRef[], head: string) {
  const track = new Map<number, PointerTarget>();
  if (message.role !== "teacher" || message.superseded ||
      (message.sceneId && message.sceneId !== scene.id) ||
      scene.revision !== head || !["current", "historical"].includes(scene.freshness)) return track;
  const available = new Set(evidence.filter(e => scene.evidence.includes(e.id) &&
    message.evidence.includes(e.id) && ["current", "historical"].includes(e.freshness) &&
    (e.kind === "context" || e.revision === head)).map(e => e.id));
  if (!available.size) return track;
  const text = "\n\n" + message.text + "\n\n";
  const cues = speechCues(message.text);
  function bind(label: string, refs: string[], stepId?: string, flowIndex?: number) {
    const ids = refs.filter(id => available.has(id));
    if (!ids.length || !label.trim()) return;
    const block = "\n\n" + label + "\n\n";
    const start = text.indexOf(block);
    if (start < 0 || start !== text.lastIndexOf(block)) return;
    const offset = speechCues(text.slice(0, start)).length;
    const source=message.spotlights?.find(s=>s.text===label && ids.includes(s.id))?.id;
    const literals = Array.from(label.matchAll(/`([^`\n]+)`/g), m => m[1]);
    for (const [i, sentence] of speechCues(label).entries()) {
      if (cues[offset + i] === sentence) {
        const quotes=source ? Array.from(sentence.matchAll(/[“"]([^"”\n]{12,})[”"]/g),match=>match[1]) : [];
        track.set(offset + i, { stepId, ...(quotes.length && {quotes}), ...(source && {source}), ...(flowIndex !== undefined && {flowIndex}), evidence: ids, literals: literals.filter(s => sentence.includes(s)) });
      }
    }
  }
  for (const assessment of message.assessments ?? []) bind(assessment.feedback, assessment.evidence);
  if (message.pointing) {
    const stops = diagramStops(scene);
    for (const {stop, text, evidence} of message.pointing) {
      const target = stops[stop];
      if (target) bind(text, evidence.filter(id => target.evidence.includes(id)), target.id, scene.flow ? stop : undefined);
    }
  } else {
    for (const step of scene.steps) bind(step.label, step.evidence, step.id);
  }
  return track;
}

// Point to a line only when the narrated identifiers locate a single line.
export function pointerLine(text: string, literals: string[]) {
  if (!literals.length) return undefined;
  function contains(line: string, literal: string) {
    const identifier = /[\w$]/;
    for (let from = 0; from < line.length; ) {
      const i = line.indexOf(literal, from);
      if (i < 0) return false;
      const end = i + literal.length;
      if (!(identifier.test(literal[0]) && identifier.test(line[i - 1] ?? "")) &&
          !(identifier.test(literal.at(-1)!) && identifier.test(line[end] ?? ""))) return true;
      from = i + 1;
    }
    return false;
  }
  const matches = text.split("\n").flatMap((line, index) =>
    literals.every(literal => contains(line, literal)) ? [index] : []);
  return matches.length === 1 ? matches[0] : undefined;
}
