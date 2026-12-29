import type {
  EvidenceRef,
  Finding,
  Lesson,
  LessonTarget,
} from "../shared/types";
import { evidenceBasis } from "../shared/evidence";
import type { RepositorySource } from "./repositories";

export function matchesPin(ref: EvidenceRef, pin: LessonTarget) {
  return (
    ref.kind !== "context" &&
    ref.repository === pin.repo &&
    ref.scope === pin.checkout &&
    ref.revision === pin.head &&
    (!ref.anchorRevision || ref.anchorRevision === pin.head)
  );
}

function sameExcerpt(a: EvidenceRef, b: EvidenceRef) {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.scope === b.scope &&
    a.revision === b.revision &&
    a.path === b.path &&
    a.digest === b.digest &&
    a.start === b.start &&
    a.end === b.end &&
    a.text === b.text &&
    a.url === b.url &&
    (a.anchorRevision ?? a.revision) === (b.anchorRevision ?? b.revision)
  );
}

// An imported citation must still resolve to the original report and checkout.
// Preserve historical IDs so links, board materials and narration stay valid.
export function reportPin(l: Lesson, ref: EvidenceRef) {
  const thread = l.investigation;
  const report = thread?.reports.find((r) => r.id === ref.reportId);
  if (
    !report?.sources.some(
      (s) => ["current", "historical"].includes(s.freshness) && s.repository === ref.repository && sameExcerpt(s, ref),
    )
  )
    return;
  return thread?.pins.find((p) => matchesPin(ref, p));
}

type Summary = {
  id: string;
  title: string;
  findings: Finding[];
  unknowns: string[];
};

export async function savedFindings(
  l: Lesson,
  query: string,
  source: RepositorySource,
  signal: AbortSignal,
) {
  const thread = l.investigation;
  const reports: Summary[] = [];
  const refs = new Map<string, EvidenceRef>();
  const result = { reports, refs };
  if (!thread || thread.open || !thread.reports.length) return result;

  const words = new Set(query.toLowerCase().match(/[\w-]{4,}/g));
  // A newer review supersedes the old one even when its sources go offline.
  const latestReview = new Map<string, string>();
  for (const report of thread.reports)
    for (const finding of report.findings)
      if (finding.review) latestReview.set(finding.review.id, report.id);
  const ranked = thread.reports
    .slice()
    .reverse()
    .map((r, index) => {
      const text = [
        r.title,
        ...r.findings.flatMap((f) => [f.text, f.review?.claim]),
        ...r.sources.map((s) => s.path),
      ]
        .join(" ")
        .toLowerCase();
      return {
        r,
        index,
        score: [...words].filter((w) => text.includes(w)).length +
          (r.view && r.view.scene === l.view?.scene && r.view.step === l.view.step ? 20 : 0),
      };
    });
  // Always include the latest outcome, then retrieve relevant earlier tangents.
  const latest = ranked.shift()!;
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  const selected = [latest, ...ranked.filter((x) => x.score).slice(0, 5)].sort(
    (a, b) => a.index - b.index,
  );
  const checks = new Map<LessonTarget, Promise<boolean>>();
  const existing = new Map(l.evidence.map((e) => [e.id, e]));
  for (const { r, index } of selected) {
    const findings: Finding[] = [];
    for (const finding of r.findings) {
      if (finding.review && latestReview.get(finding.review.id) !== r.id) continue;
      const candidates = new Map<string, EvidenceRef>();
      for (const id of new Set(finding.evidence)) {
        const e = r.sources.find((s) => s.id === id);
        if (
          !e ||
          !["current", "historical"].includes(e.freshness) ||
          (finding.kind !== "inferred" && evidenceBasis(e) !== finding.kind)
        )
          break;
        const pin = thread.pins.find((p) => matchesPin(e, p));
        if (!pin) break;
        const prior = refs.get(id) ?? existing.get(id);
        if (
          prior &&
          (!sameExcerpt(prior, e) ||
            (prior.repository ?? l.target.repo) !== e.repository)
        )
          break;
        if (!checks.has(pin))
          checks.set(
            pin,
            source.verifyAccess(pin, signal).then(
              () => true,
              () => {
                signal.throwIfAborted();
                return false;
              },
            ),
          );
        if (!(await checks.get(pin))) break;
        candidates.set(id, prior ?? { ...e, reportId: r.id });
      }
      // Never present a comparison with only one side verified.
      if (
        !candidates.size ||
        candidates.size !== new Set(finding.evidence).size ||
        new Set([...refs.keys(), ...candidates.keys()]).size > 14
      )
        continue;
      for (const [id, e] of candidates) refs.set(id, e);
      findings.push(finding);
    }
    const unknowns =
      !index && findings.length === r.findings.length ? r.unknowns : [];
    if (findings.length || unknowns.length)
      reports.push({ id: r.id, title: r.title, findings, unknowns });
  }
  return result;
}
