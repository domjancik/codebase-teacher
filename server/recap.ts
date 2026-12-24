import { z } from "zod";
import { topicNotes } from "../shared/recap";
import type { Lesson, Claim, LessonCard, RecapContent } from "../shared/types";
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

// Project historical lessons on read. Saved text and its source set stay
// together, including when the learner restores a previous version.
export function recapCard(l: Lesson): LessonCard {
  if (isSavedRecap(l.card)) return l.card;
  const notes = topicNotes(l);
  if (!notes.length) return l.card;
  // A correction can be relevant even when it earns no curriculum credit.
  const verified = l.messages
    .filter(m => m.role === "teacher" && !m.failure && !m.superseded)
    .flatMap(m => m.investigationNotes ?? []);
  if (verified.length) notes.push({
    topic: "Investigation follow-ups",
    text: [...new Set(verified.map(note => note.text))].join("\n\n"),
    sources: verified.flatMap(note => note.sources),
  });
  return {
    ...l.card,
    recap: notes.map(n => n.topic + "\n" + n.text).join("\n\n"),
    sources: [...new Set(notes.flatMap(n => n.sources))],
  };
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
  generated?: LessonCard,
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
    if (generated && generated !== card) {
      card.recap = generated.recap;
      card.sources = generated.sources;
    } else if (claims.length) {
      const lines = new Set(card.recap.split("\n").filter(Boolean));
      for (const claim of claims) lines.add(claim.text);
      card.recap = [...lines].join("\n");
      card.sources = [...new Set([...card.sources, ...claims.flatMap(c => c.evidence)])];
    }
    card.decisions = [...new Set([...card.decisions, ...unknowns])].slice(-30);
  }
  if (question && !card.checks.includes(question)) card.checks.push(question);
  if (before !== generatedFields(card)) card.version++;
}
