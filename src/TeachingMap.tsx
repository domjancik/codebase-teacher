import type { BoardScene, Step, EvidenceRef } from "../shared/types";
import { layoutFor, phaseFor } from "../shared/presentation";
import { plain, Inline } from "./Inline";

export function TeachingMap({
  scene,
  steps,
  index,
  pointer,
  select,
  evidence,
  zoom,
}: {
  scene: BoardScene;
  steps: Step[];
  index: number;
  pointer?: string;
  select: (index: number) => void;
  evidence: EvidenceRef[];
  zoom: boolean;
}) {
  const layout = layoutFor(scene);
  const edges =
    scene.type === "graph"
      ? scene.edges.filter(
          (e) =>
            steps.some((s) => s.id === e.from) &&
            steps.some((s) => s.id === e.to),
        )
      : [];
  const selected = steps[index];
  const linked = edges.filter(
    (e) => e.from === selected.id || e.to === selected.id,
  );
  const label = (s: Step) => {
    if (s.node) return s.node;
    const lead =
      s.label.match(/^\*\*([^*]+)\*\*/)?.[1] ??
      plain(s.label).split(/(?<=[.!?])\s/)[0];
    return lead.length > 75
      ? lead.slice(0, 72).replace(/\s+\S*$/, "") + "…"
      : lead;
  };
  const groups = new Map<string, number[]>();
  const grouped = layout === "schema" || layout === "boundaries";
  steps.forEach((s, i) => {
    if (
      zoom &&
      i !== index &&
      !linked.some((e) => e.from === s.id || e.to === s.id)
    )
      return;
    const owner = grouped
      ? s.group ||
        evidence
          .find((e) => s.evidence.includes(e.id))
          ?.path.match(/workspaces\/([^/]+)/)?.[1] ||
        scene.title
      : "";
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner)!.push(i);
  });
  function node(i: number) {
    const s = steps[i];
    return (
      <button
        key={i}
        className="mapNode"
        aria-pressed={index === i}
        data-teacher-pointer={pointer === s.id ? "node" : undefined}
        onClick={() => select(i)}
      >
        {!grouped && <b>{i + 1}</b>}
        <span>
          {layout === "comparison" && (
            <small>{s.kind === "intended" ? "Documented" : s.kind}</small>
          )}
          {layout === "comparison" ? <Inline text={s.label} /> : label(s)}
        </span>
      </button>
    );
  }
  function link(from: string, to: string) {
    const edge = edges.find((e) => e.from === from && e.to === to);
    if (!edge) return null;
    return (
      <small className="handoff">
        {layout === "sequence" ? "→" : "↓"} {edge.label}
      </small>
    );
  }
  if (layout === "sequence" && edges.length) {
    const lanes = steps
      .map((s, i) => ({ s, i }))
      .filter(({ i }) => groups.get("")?.includes(i));
    const column = (key: string) => lanes.findIndex(({ s }) => s.id === key);
    return (
      <div className="teachingMap sequence">
        <div
          className="lifelines"
          style={{
            gridTemplateColumns:
              "repeat(" + lanes.length + ", minmax(112px,1fr))",
          }}
        >
          {lanes.map(({ s, i }) => (
            <div key={s.id} className="actor">
              {node(i)}
            </div>
          ))}
          {edges.map((edge, row) => {
            const a = column(edge.from),
              b = column(edge.to);
            if (a < 0 || b < 0) return null;
            const labelText = edge.label || "Handoff";
            return (
              <button
                className="signal"
                key={row}
                data-direction={a === b ? "self" : a < b ? "right" : "left"}
                aria-label={
                  label(lanes[a].s) + " " + labelText + " " + label(lanes[b].s)
                }
                data-lit={pointer === edge.to || pointer === edge.from}
                style={{
                  marginInline:
                    a === b ? "8%" : 50 / (Math.abs(a - b) + 1) + "%",
                  gridRow: row + 2,
                  gridColumn: Math.min(a, b) + 1 + " / " + (Math.max(a, b) + 2),
                }}
                onClick={() => select(lanes[b].i)}
              >
                {labelText}
                {a === b ? " ↻" : ""}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div className={"teachingMap " + layout}>
      {[...groups].map(([name, indices]) => (
        <div key={name} className="mapGroup">
          {name && <strong>{name}</strong>}
          {indices.map((i, k) => {
            const s = steps[i],
              prev = steps[indices[k - 1]];
            const phase = phaseFor(s, layout);
            const outgoing = edges.filter((e) => e.from === s.id);
            return (
              <div key={i} className="mapEntry">
                {!grouped &&
                  phase &&
                  (!prev || phaseFor(prev, layout) !== phase) && (
                    <strong>{phase}</strong>
                  )}
                {!grouped &&
                  prev &&
                  !["decision", "states"].includes(layout) &&
                  link(prev.id, s.id)}
                {node(i)}
                {outgoing
                  .filter(
                    (e) =>
                      grouped ||
                      layout === "states" ||
                      layout === "decision" ||
                      e.to !== steps[indices[k + 1]]?.id,
                  )
                  .map((e, j) => {
                    const dest = steps.findIndex((t) => t.id === e.to);
                    return (
                      <button
                        key={j}
                        className="mapLink"
                        onClick={() => select(dest)}
                      >
                        {e.label} → {label(steps[dest])}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
