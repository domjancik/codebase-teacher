import type { EvidenceRef } from "./types";

const testPath = /(?:^|[/._-])(?:__tests__|tests?|spec)(?:[/._-]|$)/i;
export function gitSourceKind(path: string) {
  if (/\.(?:md|mdx|rst|adoc)$/i.test(path)) return "guide";
  return testPath.test(path) || /(?:Tests?|Spec)\.[^.]+$/.test(path)
    ? "test"
    : "code";
}

// Diffs and older lessons can label a document as code. Keep the original
// evidence IDs and the diff renderer while classifying what the source proves.
export function evidenceBasis(
  e: Pick<EvidenceRef, "kind" | "path" | "observation">,
) {
  if (e.kind === "context") {
    const observation = e.observation;
    return observation?.environment?.trim() &&
      Date.parse(observation.from) <= Date.parse(observation.to)
      ? "observed"
      : "documented";
  }
  const kind = gitSourceKind(e.path);
  if (e.kind === "guide" || kind === "guide") return "documented";
  if (e.kind === "test" || kind === "test") return "tested";
  return "implemented";
}
