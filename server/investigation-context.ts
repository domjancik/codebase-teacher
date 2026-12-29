import { hash } from "./git";
import type { BoardScene, Lesson, Message } from "../shared/types";
import { restorePositions, routeFor } from "../shared/presentation";

// Only public lesson content can become a claim. The private teaching model
// includes answers that a learner may still be working towards.
export function investigationContext(l: Lesson, request: string) {
  const thread = l.investigation!;
  const selected = thread.reports.find((r) => r.id === l.pendingTurn?.report);
  const view = selected?.view ?? l.view;
  const materials = view?.materials ?? [];
  const positions = restorePositions(l.board, materials, view?.positions ?? "");
  const refs = new Set<string>();
  const claims = new Map<string, string>();
  function describe(scene: BoardScene, main: boolean) {
    const pos = positions[scene.id];
    const route = routeFor(scene, main ? view?.scenario : pos?.path);
    const stop =
      scene.flow?.[
        main
          ? (view?.stop ??
            scene.flow.findIndex(
              (s) => scene.steps[s.claim]?.id === view?.step,
            ))
          : (pos?.index ?? 0)
      ];
    const step = main
      ? scene.steps.find((s) => s.id === view?.step)
      : stop
        ? scene.steps[stop.claim]
        : route.steps[pos?.index ?? 0];
    const claimId = step && (step.kind || step.claimIds.length)
      ? hash(step.label).slice(0, 12) : undefined;
    if (step) {
      for (const key of step.evidence) refs.add(key);
      if (claimId) claims.set(claimId, step.label);
    }
    const label = (id: string) =>
      scene.steps.find((s) => s.id === id)?.node ?? id;
    return {
      claimId,
      evidence: step?.evidence,
      title: scene.title,
      scenario: route.scenario?.name,
      stop,
      focus: step?.label,
      node: step?.node,
      path: route.steps
        .map((s) => s.node ?? s.label.slice(0, 120))
        .slice(0, 32),
      connections:
        scene.type === "graph"
          ? scene.edges
              .filter((e) => e.from === step?.id || e.to === step?.id)
              .map((e) => ({ ...e, from: label(e.from), to: label(e.to) }))
          : undefined,
    };
  }
  const scene = view ? l.board.find((s) => s.id === view.scene) : l.board[0];
  const focus = scene && describe(scene, true);
  const pinned = l.board
    .filter((s) => materials.includes("scene:" + s.id))
    .slice(0, 8)
    .map((s) => describe(s, false));
  for (const id of materials)
    if (id.startsWith("source:")) refs.add(id.slice(7));
  const words = new Set(
    [request.slice(-2000), focus?.node, focus?.focus, selected?.title]
      .join(" ")
      .toLowerCase()
      .match(/[\w-]{4,}/g),
  );
  function history(rows: Message[], lesson: boolean) {
    const ranked = rows
      .filter((m) => !m.superseded && !m.failure)
      .reverse()
      .map((m, i) => {
        const text =
          m.role === "teacher"
            ? m.text.split("**Proposed improvement**")[0].trim()
            : m.text;
        const lower = text.toLowerCase();
        const score =
          (i < 6 ? 100 : 0) +
          (m.id === selected?.id ? 1000 : 0) +
          (m.sceneId && m.sceneId === scene?.id ? 30 : 0) +
          (m.evidence.some((id) => refs.has(id)) ? 12 : 0) +
          [...words].filter((w) => lower.includes(w)).length;
        return { m, i, score, text };
      })
      .filter((r) => r.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, 16);
    let remaining = 24000;
    return ranked
      .flatMap(({ m, i, text }) => {
        if (!remaining) return [];
        const excerpt = text.slice(
          0,
          Math.min(remaining, i === 0 ? 8000 : 4000),
        );
        remaining -= excerpt.length;
        if (lesson && m.role === "teacher") {
          for (const key of m.evidence) refs.add(key);
          excerpt.split(/\n\s*\n/).forEach((p) => {
            if (claims.size < 32 && p && !p.endsWith("?"))
              claims.set(hash(p).slice(0, 12), p);
          });
        }
        return [{ role: m.role, text: excerpt, i }];
      })
      .sort((a, b) => b.i - a.i)
      .map(({ role, text }) => ({ role, text }));
  }
  const messages = [
    ...history(l.messages, true),
    ...history(thread.messages, false),
  ];
  const paths = l.evidence
    .filter((e) => e.kind !== "context" && refs.has(e.id))
    .map((e) => e.path);
  const query = [
    l.target.track?.title,
    ...messages.slice(-5).map((m) => m.text),
    ...paths.slice(0, 12),
    focus?.title,
    focus?.node,
    focus?.focus,
    request,
  ].join("\n");
  return { view, claims, refs, query, messages, focus, pinned, selected };
}
