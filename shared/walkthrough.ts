import type { BoardScene } from "./types";

// Several visible handoffs can be supported by the same source claim.
export function diagramStops(scene: BoardScene) {
  if (scene.flow?.length) return scene.flow.map(({claim, ...handoff}, stop) => ({
    ...scene.steps[claim], ...handoff, stop,
  }));
  return scene.steps.map((step, stop) => ({ ...step, stop }));
}
