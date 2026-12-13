import { z } from "zod";
import type { EvidenceRef, Lesson } from "../shared/types";
import { evidenceBasis } from "../shared/evidence";
import { hash, secret } from "./git";
import type { Output } from "./runner";
import { attempts } from "./store";

export const demonstration = z
  .object({
    topic: z.string(),
    skill: z.string(),
    question: z.string(),
    learnerQuote: z.string(),
    sourceQuote: z.string(),
    evidenceId: z.string(),
    result: z.enum(["recalled", "missed"]),
    previousId: z.string().nullable(),
  })
  .strict();
export type Demonstration = z.infer<typeof demonstration>;

export type Attempt = {
  id: string;
  topic: string;
  skill: string;
  question: string;
  at: number;
  result: Demonstration["result"];
  source: string;
  path: string;
  head: string;
  answer: string;
  start: number;
  end: number;
  digest: string;
};

export function memoryScope(l: Pick<Lesson, "target">) {
  const t = l.target;
  return hash(
    JSON.stringify([
      t.actor,
      t.checkout,
      t.repo,
      t.track?.trackId,
      t.pr,
      t.mergeBase,
    ]),
  );
}

const day = 86400000;
const intervals = [1, 3, 7, 14, 30, 60];

export function schedule(entries: Attempt[], now = Date.now()) {
  const cards = new Map<
    string,
    Attempt & {
      stage: number;
      lastRecall: number;
      due: number;
      recalls: number;
    }
  >();
  for (const event of entries) {
    const prior = cards.get(event.id);
    const missed = event.result === "missed";
    if (!prior && missed) continue;
    // Earlier practice cannot postpone a scheduled check or inflate the interval.
    const stage = missed
      ? -1
      : !prior
        ? 0
        : Math.min(
            intervals.length - 1,
            prior.stage + Number(event.at >= prior.due),
          );
    const due = missed
      ? event.at + 10 * 60000
      : prior && event.at < prior.due
        ? prior.due
        : event.at + intervals[stage] * day;
    cards.set(event.id, {
      ...event,
      stage,
      due,
      lastRecall: missed ? prior!.lastRecall : event.at,
      recalls: (prior?.recalls ?? 0) + Number(!missed),
    });
  }
  return [...cards.values()]
    .sort((a, b) => a.due - b.due)
    .map((card) => ({ ...card, ready: card.due <= now }));
}

export function reviewRanges(target: Lesson["target"]) {
  return schedule(attempts(memoryScope({ target })));
}
export function memory(l: Lesson) {
  const sources = new Set(
    l.evidence
      .filter(
        (e) =>
          e.kind !== "context" &&
          e.revision === l.target.head &&
          ["current", "historical"].includes(e.freshness),
      )
      .map((e) => e.id),
  );
  return schedule(
    attempts(memoryScope(l)).filter((a) => sources.has(a.source)),
  );
}
export type Cards = ReturnType<typeof memory>;

export function recordAttempt(
  l: Lesson,
  out: Output,
  bundle: EvidenceRef[],
  cards: Cards,
): Attempt | undefined {
  const d = out.demonstration;
  const answer = l.messages.at(-2);
  if (
    !d ||
    answer?.role !== "learner" ||
    answer.superseded ||
    out.learnerIntent !== "answer or question" ||
    out.next === "clarify" ||
    secret(JSON.stringify(d))
  )
    return;
  const quote = d.learnerQuote.trim();
  if (
    !quote ||
    !answer.text.includes(quote) ||
    answer.text.trim().endsWith("?") ||
    /^(?:continue|next|skip|hint|go on|yes|no|maybe|i (?:don['’]?t )?think so)[.! ]*$/i.test(
      answer.text.trim(),
    )
  )
    return;
  const prompt = l.messages
    .slice(0, -2)
    .reverse()
    .find((m) => m.role === "teacher" && !m.failure && !m.superseded);
  const prior = cards.find((c) => c.id === d.previousId);
  if (prompt?.reviewId && prior?.id !== prompt.reviewId) return;
  if (l.target.mode === "Align a feature") return;
  if (d.previousId && !prior) return;
  const source = bundle.find((e) => e.id === d.evidenceId);
  if (
    !source ||
    source.kind === "context" ||
    source.revision !== l.target.head ||
    (source.anchorRevision && source.anchorRevision !== l.target.head) ||
    !["current", "historical"].includes(source.freshness) ||
    evidenceBasis(source) !==
      (l.target.track?.source === "pinned-guides"
        ? "documented"
        : "implemented") ||
    d.sourceQuote.trim().length < 6 ||
    !source.text.includes(d.sourceQuote.trim())
  )
    return;
  if (prior && prior.source !== source.id) return;
  const supported = out.assessments.some(
    (a) => a.status === "supported" && a.evidence.includes(source.id),
  );
  if (d.result === "recalled") {
    if (
      quote.split(/\s+/).length < 3 ||
      /^(?:i (?:don['’]?t know|am not sure)|i['’]?m not sure|some (?:automated )?(?:system|service|process)|i think so|i have no idea)[.! ]*$/i.test(
        quote,
      )
    )
      return;
    if (
      out.assessments.some(
        (a) => a.status === "conflicting" && a.evidence.includes(source.id),
      )
    )
      return;
    if (
      l.target.mode === "Explain"
        ? !out.claims.some(
            (c) => c.kind !== "unresolved" && c.evidence.includes(source.id),
          )
        : !supported
    )
      return;
  } else if (
    !prior ||
    supported ||
    !(
      out.assessments.some(
        (a) => a.status === "conflicting" && a.evidence.includes(source.id),
      ) ||
      (l.target.mode === "Explain" &&
        out.claims.some((c) => c.evidence.includes(source.id)))
    )
  )
    return;
  const topic = prior?.topic ?? d.topic.trim();
  const skill = prior?.skill ?? d.skill.trim();
  if (!skill || skill.length > 250) return;
  const question = prior?.question ?? d.question.trim();
  if (
    !topic ||
    topic.length > 100 ||
    question.split(/\s+/).length > 25 ||
    !/^[^?\n]{6,200}\?$/.test(question)
  )
    return;
  const id =
    prior?.id ??
    hash(JSON.stringify([source.id, topic.toLowerCase()])).slice(0, 20);
  return {
    id,
    topic,
    skill,
    question,
    answer: answer.id,
    at: answer.time,
    source: source.id,
    path: source.path,
    start: source.start,
    end: source.end,
    digest: source.digest,
    head: l.target.head,
    result: d.result,
  };
}

export function learningContext(cards: Cards, checks: boolean) {
  return {
    instruction:
      "Skip explanations of recent skills and move to the next unproven step. Revisit missed skills with one small example. Honor explicit requests to revisit. Prior practice is never repository evidence. " +
      (checks
        ? "At a natural pause you may ask one due recall question in a fresh scenario, before giving away its answer. Skip recent or already asked checks."
        : "Do not initiate review questions."),
    skills: cards
      .slice(0, 24)
      .map((c) => ({
        id: c.id,
        topic: c.topic,
        skill: c.skill,
        evidenceId: c.source,
        lastRecalled: new Date(c.lastRecall).toISOString(),
        status:
          c.result === "missed" ? "needs practice" : c.ready ? "due" : "recent",
        ...(checks && c.ready && { question: c.question }),
      })),
  };
}
