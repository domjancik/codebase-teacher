import type { BoardScene, Lesson, Step } from "./types";

export const layouts = [
  "pipeline",
  "boundaries",
  "sequence",
  "decision",
  "schema",
  "states",
  "timeline",
  "comparison",
] as const;
export type Layout = (typeof layouts)[number];
export type BoardView = {
  scene: string;
  step: string;
  pinned: boolean;
  positions?: string;
  materials?: string[];
  scenario?: number;
  stop?: number;
};

// Keep only references to materials already available in this lesson.
export function materialsFor(
  l: Pick<Lesson, "board" | "evidence">,
  ids: string[],
) {
  const available = new Set([
    ...l.board.map((s) => "scene:" + s.id),
    ...(l.evidence ?? []).map((e) => "source:" + e.id),
  ]);
  return [...new Set(ids)].filter((id) => available.has(id));
}

export function layoutFor(scene: BoardScene): Layout {
  if (scene.layout) return scene.layout;
  if (scene.type === "comparison") return "comparison";
  if (scene.flow) return "sequence";
  if (scene.type !== "graph") return "timeline";
  const topic = scene.title;
  if (/deploy|release|pipeline|production|build|\bCI\b/i.test(topic))
    return "pipeline";
  if (/schema|tables?|database|\bERD\b/i.test(topic)) return "schema";
  if (/state|transition|status/i.test(topic)) return "states";
  if (/architecture|boundar|ownership|components/i.test(topic))
    return "boundaries";
  if (/sequence|request|message|communication/i.test(topic)) return "sequence";
  return scene.steps.some(
    (s) => scene.edges.filter((e) => e.from === s.id).length > 1,
  )
    ? "decision"
    : "timeline";
}

export function phaseFor(step: Step, layout: Layout) {
  if (step.group) return step.group;
  if (layout !== "pipeline") return "";
  const name = step.node ?? "";
  if (/prod|approv|promot/i.test(name)) return "Production";
  if (/deploy|dev\b|sync|staging|test/i.test(name))
    return "Deployment & verification";
  if (/push|build|image|version|registry|release|\bCI\b/i.test(name))
    return "Build & publish";
  return "";
}

export function routeFor(scene: BoardScene, index?: number) {
  const scenario = index === -1 ? undefined : scene.scenarios?.[index ?? 0];
  const steps = scenario
    ? scenario.steps.map((id) => scene.steps.find((s) => s.id === id)!)
    : scene.steps;
  return { scenario, steps };
}

export type Position = { path: number; index: number };

// Compact, validated references keep lesson links independent of the source text.
export function restorePositions(
  board: BoardScene[],
  materials: string[],
  encoded: string,
) {
  const positions: Record<string, Position> = {};
  for (const token of encoded.split(",")) {
    const parts = token.split(":");
    if (parts.length !== 3) continue;
    const [id, route, offset] = parts;
    const scene = board.find((s) => s.id === id);
    if (!scene || !materials.includes("scene:" + id)) continue;
    const path = Number(route),
      index = Number(offset);
    if (
      !Number.isInteger(path) ||
      (path !== -1 && path !== 0 && !scene.scenarios?.[path])
    )
      continue;
    const count = scene.flow?.length ?? routeFor(scene, path).steps.length;
    if (Number.isInteger(index) && index >= 0 && index < count)
      positions[id] = { path, index };
  }
  return positions;
}

export function encodePositions(
  positions: Record<string, Position>,
  materials: string[],
) {
  return Object.entries(positions)
    .filter(([id]) => materials.includes("scene:" + id))
    .map(([id, p]) => [id, p.path, p.index].join(":"))
    .join(",");
}
