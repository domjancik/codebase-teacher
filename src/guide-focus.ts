import type { BoardScene, EvidenceRef, Message } from "../shared/types";

const common = new Set(
  "the this that with from when which than have then they their your into what will would does about these after".split(
    " ",
  ),
);
function terms(text: string) {
  return (text.toLowerCase().match(/[a-z0-9_-]{3,}/g) ?? []).filter(
    (w) => !common.has(w),
  );
}

// Rank only the lines inside an already cited excerpt. Generic words and
// repeated literals alone cannot identify a passage.
export function guideFocus(text: string, explanation: string) {
  const lines = text.replace(/\*\*/g, "").split("\n");
  const words = [...new Set(terms(explanation))];
  const phrases = [
    ...new Set(
      Array.from(
        explanation.matchAll(/`([^`\n]+)`|[“"]([^"”\n]{12,})[”"]/g),
        (m) => m[1] ?? m[2],
      ),
    ),
  ];
  const rows = lines.map((line, index) => ({
    index,
    line,
    words: new Set(terms(line)),
  }));
  const weights = words.map(
    (w) =>
      [
        w,
        1 / Math.sqrt(rows.filter((r) => r.words.has(w)).length || 1),
      ] as const,
  );
  const ranked = rows
    .map((row) => {
      const matches = weights.filter(([w]) => row.words.has(w));
      let score = matches.reduce((n, [, weight]) => n + weight, 0);
      let exact = false;
      for (const phrase of phrases) {
        const match = (line: string) =>
          line.includes("`" + phrase + "`") ||
          (phrase.length >= 8 && line.replaceAll("`", "").includes(phrase));
        if (!match(row.line)) continue;
        const count = lines.filter(match).length;
        if (count === 1) exact = true;
        score += Math.min(12, phrase.length) / count;
      }
      return { index: row.index, score, exact, matched: matches.length };
    })
    .sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (
    !best ||
    (!best.exact && (best.matched < 3 || best.score < 2)) ||
    (second && best.score - second.score < 0.25)
  )
    return;
  return best;
}

export function stepPassage(
  scene: BoardScene,
  stepId: string | undefined,
  stop: number | undefined,
  message?: Message,
) {
  const index = scene.steps.findIndex((s) => s.id === stepId);
  const step = scene.steps[index];
  if (!step) return;
  const narration =
    message?.sceneId === scene.id
      ? message.pointing?.filter((p) => p.stop === (stop ?? index))
      : undefined;
  if (!narration?.length) return step;
  return {
    label: narration.map((p) => p.text).join(" "),
    evidence: step.evidence.filter((id) =>
      narration.some((p) => p.evidence.includes(id)),
    ),
  };
}

export function guideMaterial(
  ref: EvidenceRef,
  passage: ReturnType<typeof stepPassage>,
  evidence: EvidenceRef[],
) {
  if (!passage || ref.kind !== "guide") return ref;
  const candidates = evidence.filter(
    (e) =>
      e.kind === "guide" &&
      e.path === ref.path &&
      e.revision === ref.revision &&
      e.scope === ref.scope &&
      passage.evidence.includes(e.id),
  );
  return (
    candidates
      .map((e) => ({ e, score: guideFocus(e.text, passage.label)?.score ?? 0 }))
      .sort(
        (a, b) =>
          b.score - a.score || Number(b.e === ref) - Number(a.e === ref),
      )[0]?.e ?? ref
  );
}

// A single Markdown source line can contain an entire paragraph.
export function guideSentence(line: string, explanation: string) {
  const sentences = line.split(/(?<=[.!?])\s+/);
  if (sentences.length < 2) return;
  const best = guideFocus(sentences.join("\n"), explanation);
  return best && sentences[best.index];
}
