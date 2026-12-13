import { z } from "zod";
import type { Claim, LessonCard, RecapContent } from "../shared/types";
import { secret } from "./git";

const recapEdit = z.object({
  version: z.number().int().positive(),
  recap: z.string(),
  decisions: z.array(z.string()).optional(),
  acceptSuggestion: z.boolean().optional(),
  dismissSuggestion: z.boolean().optional(),
  restoreVersion: z.number().int().positive().optional(),
});

export function editRecap(card: LessonCard, body: unknown) {
  const edit = recapEdit.parse(body);
  if (edit.version !== card.version)
    throw Error("Recap changed. Reopen the current version.");
  if (secret(edit.recap) || secret(JSON.stringify(edit.decisions ?? [])))
    throw Error("Remove the credential from this recap.");
  if (edit.acceptSuggestion && edit.dismissSuggestion)
    throw Error(
      "Choose whether to include or dismiss the suggested additions.",
    );
  if ((edit.acceptSuggestion || edit.dismissSuggestion) && !card.suggestion)
    throw Error("No suggested additions are available.");
  const previous = card.history?.find(
    (entry) => entry.version === edit.restoreVersion,
  );
  if (edit.restoreVersion !== undefined && !previous)
    throw Error("That saved recap is unavailable.");
  const sources = previous?.sources ?? card.sources;
  card.sources =
    edit.acceptSuggestion && card.suggestion
      ? [...new Set([...sources, ...card.suggestion.sources])]
      : sources;
  card.recap = edit.recap;
  card.decisions = edit.decisions ?? previous?.decisions ?? card.decisions;
  if (edit.acceptSuggestion || edit.dismissSuggestion) delete card.suggestion;
  card.edited = true;
  card.version++;
  card.history ??= [];
  card.history.unshift({
    version: card.version,
    savedAt: Date.now(),
    recap: card.recap,
    sources: [...card.sources],
    decisions: [...card.decisions],
  });
}

// Earlier persisted cards did not distinguish a saved edit from a generated summary.
// Treat their existing content as learner-owned so the next turn cannot erase it.
export function isSavedRecap(card: LessonCard) {
  return (
    card.edited ?? (card.version > 1 || !!card.recap || !!card.decisions.length)
  );
}

function generatedFields(card: LessonCard) {
  return JSON.stringify([
    card.recap,
    card.sources,
    card.decisions,
    card.suggestion,
    card.checks,
  ]);
}

export function updateRecap(
  card: LessonCard,
  claims: Claim[],
  unknowns: string[],
  question: string,
) {
  const before = generatedFields(card);
  card.edited = isSavedRecap(card);
  if (card.edited) {
    const proposal: RecapContent = card.suggestion ?? {
      recap: "",
      sources: [],
      decisions: [],
    };
    const additions = new Set(proposal.recap ? [proposal.recap] : []);
    for (const claim of claims) {
      if (
        !claim.text ||
        card.recap.includes(claim.text) ||
        proposal.recap.includes(claim.text)
      )
        continue;
      additions.add(claim.text);
      proposal.sources.push(...claim.evidence);
    }
    proposal.recap = [...additions].join("\n");
    proposal.sources = [...new Set(proposal.sources)];
    proposal.decisions = [
      ...new Set([...proposal.decisions, ...unknowns]),
    ].filter((d) => !card.decisions.includes(d));
    if (proposal.recap || proposal.decisions.length) card.suggestion = proposal;
    else delete card.suggestion;
  } else {
    if (claims.length) {
      card.recap = claims.map((c) => c.text).join("\n");
      card.sources = [...new Set(claims.flatMap((c) => c.evidence))];
    }
    card.decisions = [...new Set([...card.decisions, ...unknowns])].slice(-30);
  }
  if (question && !card.checks.includes(question)) card.checks.push(question);
  if (before !== generatedFields(card)) card.version++;
}
