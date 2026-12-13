import type { Output } from "./runner";
import type { BoardScene, EvidenceRef, Message } from "../shared/types";
import { evidenceBasis } from "../shared/evidence";

// Replies can request a closer look only at evidence used by that claim.
// Display choices stay separate from the learner's persistent pins.
export function teachingMaterials(
  out: Output,
  bundle: EvidenceRef[],
  scene?: BoardScene | null,
  compare = false,
): Pick<Message, "materials" | "spotlights"> {
  const available = new Map(bundle.map((e) => [e.id, e]));
  const keys = new Set<string>();
  const spotlights: NonNullable<Message["spotlights"]> = [];
  if (scene?.parentId) keys.add("scene:" + scene.parentId);
  const bases = new Set<string>();
  for (const claim of out.claims) {
    const id = claim.showSource;
    if (id && claim.evidence.includes(id) && available.has(id)) {
      keys.add("source:" + id);
      spotlights.push({ text: claim.text, id });
    }
    if (compare || scene?.type === "diff" || scene?.type === "comparison") {
      for (const ref of claim.evidence) {
        const e = available.get(ref);
        if (!e) continue;
        const basis = evidenceBasis(e);
        if (compare || !bases.has(basis)) keys.add("source:" + ref);
        bases.add(basis);
      }
    }
  }
  if (scene && "source" in scene) keys.delete("source:" + scene.source);
  return {
    ...(keys.size && { materials: [...keys] }),
    ...(spotlights.length && { spotlights }),
  };
}
