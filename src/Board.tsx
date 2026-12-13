import { lessonFields } from "./location";
import { Flow } from "./Flow";
import { evidenceBasis } from "../shared/evidence";
import { request } from "./api";
import "./diagram.css";
import { Inline, StepText, plain } from "./Inline";
import "./pointer.css";
import { pointerLine, pointerTrack, type PointerTarget } from "./teacher-pointer";
import type { SpokenCue } from "./voice";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Code2,
  GitBranch,
  Layers3,
  Link2,
  MousePointer2,
  Pause,
  Pin,
  Play,
  Workflow,
} from "lucide-react";
import type { Lesson, BoardScene, EvidenceRef } from "../shared/types";
function Source({ e, focus }: { e: EvidenceRef; focus?: PointerTarget }) {
  const pointing = focus?.evidence.includes(e.id);
  const lineIndex = useMemo(() => focus && pointing ? pointerLine(e.text, focus.literals) : undefined,
    [e.text, focus, pointing]);
  const pre = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const viewport = pre.current;
    if (!viewport || lineIndex === undefined) return;
    const row = viewport.children[lineIndex]?.getBoundingClientRect();
    const area = viewport.getBoundingClientRect();
    if (row && (row.top < area.top || row.bottom > area.bottom)) {
      viewport.scrollTop += row.top - area.top - (area.height - row.height) / 2;
    }
  }, [e.id, lineIndex]);
  const lines = e.text.split("\n");
  return (
    <section className="source" data-teacher-pointer={pointing && lineIndex === undefined ? "excerpt" : undefined}>
      <header>
        {pointing ? <MousePointer2 size={15} aria-label="Teacher pointer" /> : <Code2 size={15} />}
        <b>{e.path}</b> <span>{evidenceBasis(e)}</span>
        <small>
          {(e.anchorRevision ?? e.revision)?.slice(0, 8) ?? "Context"}
        </small>
      </header>
      <pre ref={pre}>
        {lines.map((line, i) => (
          <div
            key={i}
            data-teacher-pointer={i === lineIndex ? "line" : undefined}
            className={
              e.kind === "diff"
                ? line.startsWith("+")
                  ? "add"
                  : line.startsWith("-")
                    ? "del"
                    : line.startsWith("@@")
                      ? "hunk"
                      : ""
                : ""
            }
          >
            <i>{e.kind === "diff" ? "" : e.start + i}</i>
            <code>
              {line
                .split(
                  /(\b(?:return|await|async|function|const|class|if|else|export|import|def|raise|throw|true|false)\b|"[^"]*"|'[^']*')/g,
                )
                .map((s, j) => (
                  <span key={j} className={j % 2 ? "token" : ""}>
                    {s}
                  </span>
                ))}
            </code>
          </div>
        ))}
      </pre>
      {e.url && (
        <a href={e.url} target="_blank" rel="noreferrer">
          <Link2 size={13} />
          Open pinned source
        </a>
      )}
    </section>
  );
}
const pointerPreference = "teacher.board.pointer";
export function Board({ l, openScene, spokenCue, onAsk }: {
  onAsk?: (scene: string, step: string, label: string, expand: boolean) => void;
  l: Lesson; openScene?: { id: string } | null; spokenCue?: SpokenCue | null;
}) {
  const [pointerEnabled, setPointerEnabled] = useState(() => {
    try { return localStorage.getItem(pointerPreference) !== "off"; } catch { return true; }
  });
  function togglePointer() {
    setPointerEnabled(!pointerEnabled);
    try { localStorage.setItem(pointerPreference, pointerEnabled ? "off" : "on"); } catch {}
  }
  const [zoom, setZoom] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const [manual, setManual] = useState(l.view?.pinned ? l.view.scene : ""),
    [step, setStep] = useState(()=>Math.max(0,
      (l.board.find(s=>s.id===manual)??l.board[0])?.steps.findIndex(s=>s.id===l.view?.step)??0)) ,
    [play, setPlay] = useState(false),
    [source, setSource] = useState(""),
    [scenario, setScenario] = useState("");
  useEffect(() => {
    if (openScene) setManual(openScene.id === l.board[0]?.id && l.board[0].flow ? "" : openScene.id);
  }, [openScene]);
  const scene = l.board.find((s) => s.id === manual) ?? l.board[0];
  useEffect(() => {
    setStep(
      Math.max(
        0,
        scene?.steps.findIndex(
          (s) => l.view?.scene === scene.id && s.id === l.view.step,
        ) ?? 0,
      ),
    );
    setPlay(false);
    setSource("");
    setScenario("");
    setZoom(false);
  }, [scene?.id, l.id]);
  const speaking = pointerEnabled && spokenCue ? (l.partial?.id === spokenCue.messageId ? l.partial : l.messages.find(m => m.id === spokenCue.messageId)) : undefined;
  const track = useMemo(() => speaking && scene ? pointerTrack(speaking, scene, l.evidence, l.target.head) : undefined,
    [speaking, scene, l.evidence, l.target.head]);
  const target = spokenCue && track ? track.get(spokenCue.index) : undefined;
  const route = scene?.scenarios?.find((s) => s.name === scenario)?.steps;
  const visibleSteps = route
    ? route.map((id) => scene.steps.find((s) => s.id === id)!)
    : (scene?.steps ?? []);
  useEffect(() => {
    if (!play || !scene) return;
    const i = setInterval(
      () =>
        setStep((s) => {
          if (s + 1 >= visibleSteps.length) {
            setPlay(false);
            return s;
          }
          return s + 1;
        }),
      1600,
    );
    return () => clearInterval(i);
  }, [play, scene?.id, scenario]);
  const shownStep = visibleSteps[step]?.id;
  useEffect(() => {
    if (!scene || !shownStep || scene.id === l.partial?.sceneId) return;
    lessonFields(l.id,{scene:scene.id,step:shownStep,pin:manual?"1":undefined,report:undefined});
    const timer = setTimeout(
      () =>
        void request("lessons/" + l.id + "/view", {
          scene: scene.id,
          step: shownStep,
          pinned: !!manual,
        }).catch(() => {}),
      100,
    );
    return () => clearTimeout(timer);
  }, [scene?.id, shownStep, manual, l.id, l.partial?.sceneId]);
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const dot = marker.current;
    const board = body.current;
    const element = board?.querySelector("[data-teacher-pointer]");
    if (!dot || !board) return;
    if (!target || !element) {
      dot.removeAttribute("data-active");
      return;
    }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const viewport = board.closest(".boardScroll");
    const item = element.getBoundingClientRect();
    if (viewport && (!manual || speaking?.pointing)) {
      const area = viewport.getBoundingClientRect();
      if (item.height && (item.bottom <= area.top || item.top >= area.bottom)) {
        viewport.scrollBy({
          top: item.top - area.top - Math.max(12, (area.height - item.height) / 2),
          behavior: reduced ? "instant" : "smooth",
        });
      }
    }
    const pre = element.closest("pre");
    const place = () => {
      const bounds = board.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const clip = pre?.getBoundingClientRect();
      const x = (clip?.left ?? box.left) - bounds.left;
      const y = box.top - bounds.top + Math.min(36, box.height / 2);
      dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      dot.toggleAttribute("data-active", !!box.height &&
        (!clip || (box.bottom > clip.top && box.top < clip.bottom)));
    };
    // The first cue appears in place. Later cues travel from the last position.
    dot.toggleAttribute("data-travel", !!dot.style.transform);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(board);
    observer.observe(element);
    pre?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      pre?.removeEventListener("scroll", place);
    };
  }, [target, manual, speaking?.pointing, scene?.id, zoom, scenario, source]);
  if (!scene)
    return (
      <div className="emptyBoard">
        <span className="largeIcon">
          <BookOpen />
        </span>
        <h2>
          {l.target.mode === "Explain"
            ? "Waiting for a sourced explanation"
            : "Your explanation comes first"}
        </h2>
        <p>
          {l.target.mode === "Explain"
            ? "Ask the teacher about a path in this revision."
            : "Answer in the conversation to reveal the evidence board."}
        </p>
      </div>
    );
  const focus = target?.stepId && !visibleSteps.some(s => s.id === target.stepId) ? undefined : target;
  const current = visibleSteps[step] ?? visibleSteps[0],
    chosen = l.evidence.find((e) => e.id === source),
    baseSource = "source" in scene ? l.evidence.find((e) => e.id === scene.source) : undefined;
  const citedSource = focus?.evidence.map(id => l.evidence.find(e => e.id === id))
    .find(e => e && e.kind !== "context" && (scene.type !== "diff" || e.kind === "diff"));
  const code = baseSource && !manual && !chosen && citedSource && !focus?.evidence.includes(baseSource.id)
    ? citedSource : baseSource;
  const references = [...new Set([...(current?.evidence ?? scene.evidence), ...(focus?.evidence ?? [])])];
  const pointToReference = focus && !(focus.stepId && !baseSource) &&
    !focus.evidence.some(id => id === code?.id || id === chosen?.id);
  const parent = l.board.find(s => s.id === scene.parentId);
  const connected = new Set([current?.id]);
  if (zoom && scene.type === "graph") {
    for (const edge of scene.edges) {
      if (edge.from === current?.id || edge.to === current?.id) {
        connected.add(edge.from);
        connected.add(edge.to);
      }
    }
  }
  const workspaces = new Map<string, string>();
  for (const s of scene.steps) {
    for (const id of s.evidence) {
      const path = l.evidence.find(e => e.id === id)?.path;
      const workspace = path?.match(/^workspaces\/([^/]+)\//)?.[1];
      if (workspace && !workspaces.has(workspace)) workspaces.set(workspace, s.id);
    }
  }
  function inspect(id: string) {
    const index = visibleSteps.findIndex(s => s.id === id);
    if (index < 0) setScenario("");
    const selected = scene.steps.find(s => s.id === id)!;
    setManual(scene.id);
    setPlay(false);
    setStep(index >= 0 ? index : scene.steps.indexOf(selected));
    setSource(selected.evidence[0]);
  }
  function select(s: BoardScene) {
    setManual(s.id);
    setStep(0);
    setPlay(false);
  }
  return (
    <div className="boardBody" ref={body}>
      {pointerEnabled && <span key={scene.id} className="teacherMarker" ref={marker} aria-hidden="true" />}
      <div className="boardNav">
        <select
          aria-label="Board scene"
          value={scene.id}
          onChange={(e) =>
            select(l.board.find((s) => s.id === e.target.value)!)
          }
        >
          {l.board.map((s) => (
            <option key={s.id} value={s.id}>
              {plain(s.title)} · {s.flow ? "flow" : s.type}
            </option>
          ))}
        </select>
        <button type="button" className="quiet pointerToggle" aria-pressed={pointerEnabled}
          onClick={togglePointer} title="Highlight board items as the teacher speaks">
          <MousePointer2 size={15} />Teacher pointer
        </button>
        <button
          className="quiet"
          onClick={() => setManual(manual ? "" : scene.id)}
        >
          <Pin size={15} />
          {manual ? "Follow teacher" : "Pin scene"}
        </button>
      </div>
      <div className="scene">
        <div className="kicker">
          <Workflow size={14} />
          {scene.flow ? "Communication flow" : scene.type+" scene"} <span>· {scene.freshness}</span>
        </div>
        <h2>
          <Inline text={scene.title} />
        </h2>
        {(scene.scenarios?.length ?? 0) > 0 && (
          <label className="scenario">
            Scenario
            <select
              value={scenario}
              onChange={(e) => {
                setManual(scene.id);
                setScenario(e.target.value);
                setStep(0);
                setPlay(false);
              }}
            >
              <option value="">Main path</option>
              {scene.scenarios?.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          </label>
        )}
        {scene.type === "graph" && current && (
          <>
            {parent && <button className="quiet" onClick={() => select(parent)}>
              <ChevronLeft size={14} /> Back to {plain(parent.title)}
            </button>}
            {workspaces.size > 1 && <div className="diagramTools">
              <span>Workspaces</span>
              {[...workspaces].map(([name, id]) => (
                <button key={name} onClick={() => { inspect(id); setZoom(true); }}>{name}</button>
              ))}
            </div>}
            <div className="diagramTools">
              <strong>{current.node || plain(current.label)}</strong>
              {onAsk && <>
                <button disabled={!!l.active} onClick={() =>
                  onAsk(scene.id, current.id, current.node || plain(current.label), false)}>Explain this node</button>
                <button disabled={!!l.active} onClick={() => {
                  setManual("");
                  onAsk(scene.id, current.id, current.node || plain(current.label), true);
                }}>Expand subsystem</button>
              </>}
              <button aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
                {zoom ? "Show full diagram" : "Focus connections"}
              </button>
            </div>
            <Graph
              scene={zoom ? {...scene, steps: scene.steps.filter(s => connected.has(s.id)),
                edges: scene.edges.filter(e => connected.has(e.from) && connected.has(e.to))} : scene}
              stepId={current.id}
              pointerId={focus?.stepId}
              spoken={spokenCue?.text}
              select={inspect}
            />
          </>
        )}
        {scene.flow ? (
          <Flow scene={scene} active={current?.id} pointer={focus?.stepId} pointerIndex={focus?.flowIndex}
            select={id => {
              const index = visibleSteps.findIndex(s => s.id === id);
              if (index >= 0) { setStep(index); setPlay(false); setSource(visibleSteps[index].evidence[0]); }
            }} />
        ) : code ? (
          <Source e={code} focus={focus} />
        ) : (
          <div className={"steps " + scene.type}>
            {visibleSteps.map((s, i) => (
              <button
                className={step === i ? "selected" : ""}
                key={s.id}
                data-teacher-pointer={scene.type !== "graph" && s.id === focus?.stepId ? "step" : undefined}
                onClick={() => {
                  setManual(scene.id);
                  setStep(i);
                  setSource(s.evidence[0]);
                }}
              >
                {scene.type === "graph" ? (
                  <GitBranch size={16} />
                ) : (
                  <b>{String(i + 1).padStart(2, "0")}</b>
                )}
                {s.kind && <small className="kind">{s.kind === "intended" ? "documented" : s.kind}</small>}
                <StepText text={s.label} />
                {scene.type === "graph" &&
                  scene.edges.some((e) => e.from === s.id) && (
                    <ChevronRight size={14} />
                  )}
              </button>
            ))}
          </div>
        )}
        {visibleSteps.length > 1 && (
          <div className="playbar">
            <button
              title="Previous step"
              disabled={step === 0}
              onClick={() => setStep(step - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              onClick={() => {
                setManual(scene.id);
                if (step === visibleSteps.length - 1) setStep(0);
                setPlay(!play);
              }}
            >
              {play ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <input
              aria-label="Scene step"
              type="range"
              min="0"
              max={visibleSteps.length - 1}
              value={step}
              onChange={(e) => {
                setManual(scene.id);
                setPlay(false);
                setStep(+e.target.value);
              }}
            />
            <button
              disabled={step === visibleSteps.length - 1}
              title="Next step"
              onClick={() => setStep(step + 1)}
            >
              <ChevronRight size={16} />
            </button>
            <small>
              {step + 1} / {visibleSteps.length}
            </small>
          </div>
        )}
        <div className="evidence">
          <h3>
            <Layers3 size={16} />
            Evidence
          </h3>
          {references.map((id) => {
            const e = l.evidence.find((e) => e.id === id);
            return (
              e && (
                <button key={id} onClick={() => setSource(id)}
                  data-teacher-pointer={pointToReference && focus.evidence.includes(id) ? "reference" : undefined}>
                  <Link2 size={13} />
                  {evidenceBasis(e)} · {e.path}
                  {e.start ? " · L" + e.start + "–" + e.end : ""}
                </button>
              )
            );
          })}
        </div>
        {chosen && chosen.id !== code?.id && <Source e={chosen} focus={focus} />}
      </div>
    </div>
  );
}

function Graph({
  scene,
  stepId,
  pointerId,
  spoken,
  select,
}: {
  scene: Extract<BoardScene, { type: "graph" }>;
  stepId?: string;
  pointerId?: string;
  spoken?: string;
  select: (id: string) => void;
}) {
  function narrated(edge: {from:string; to:string; label?:string}) {
    if (!spoken || !pointerId || (edge.from !== pointerId && edge.to !== pointerId)) return false;
    const other = scene.steps.find(s => s.id === (edge.from === pointerId ? edge.to : edge.from));
    const text = spoken.toLowerCase();
    return !!other?.node && text.includes(other.node.toLowerCase()) ||
      !!edge.label && text.includes(edge.label.toLowerCase()) &&
        scene.edges.filter(e => e.label === edge.label && (e.from === pointerId || e.to === pointerId)).length === 1;
  }
  if (scene.steps.some((s) => s.node)) {
    const seen = new Set<string>();
    const node = (id: string) => {
      const pointed = pointerId === id && !seen.has(id);
      seen.add(id);
      const step = scene.steps.find((s) => s.id === id)!;
      return (
        <button type="button" aria-pressed={step.id === stepId} data-teacher-pointer={pointed ? "node" : undefined}
          onClick={() => select(step.id)} title={plain(step.label)}>
          {step.node || <Inline text={step.label} />}
        </button>
      );
    };
    const incoming = new Set(scene.edges.map((e) => e.to));
    return (
      <div className="relationshipDiagram" aria-label={plain(scene.title)} role="group">
        {scene.steps.map((s) => {
          const edges = scene.edges.filter((e) => e.from === s.id);
          if (!edges.length && incoming.has(s.id)) return null;
          return (
            <div className="relationshipGroup" key={s.id}>
              {node(s.id)}
              {edges.length > 0 && <ul>
                {edges.map((edge, i) => (
                  <li key={i} className={narrated(edge) ? "spokenEdge" : undefined}>
                    <span><Inline text={edge.label || "connects to"} /> <b aria-hidden="true">→</b></span>
                    {node(edge.to)}
                  </li>
                ))}
              </ul>}
            </div>
          );
        })}
      </div>
    );
  }
  const pos = (id: string) => {
    const i = scene.steps.findIndex((s) => s.id === id);
    return { x: 55 + (i % 3) * 110, y: 35 + Math.floor(i / 3) * 65 };
  };
  return (
    <svg
      className="graphMap"
      viewBox={"0 0 330 " + (Math.ceil(scene.steps.length / 3) * 65 + 10)}
      role="img"
      aria-label="Source-linked execution graph"
    >
      <defs>
        <marker
          id="arrow"
          markerWidth="6"
          markerHeight="6"
          refX="6"
          refY="3"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6" fill="#6a8869" />
        </marker>
      </defs>
      {scene.edges.map((e, i) => {
        const a = pos(e.from),
          b = pos(e.to),
          angle = Math.atan2(b.y - a.y, b.x - a.x);
        return (
          <line
            key={i}
            x1={a.x + 18 * Math.cos(angle)}
            y1={a.y + 18 * Math.sin(angle)}
            x2={b.x - 19 * Math.cos(angle)}
            y2={b.y - 19 * Math.sin(angle)}
            stroke={narrated(e) ? "#b46d0b" : "#6a8869"}
            strokeWidth={narrated(e) ? 4 : 2}
            markerEnd="url(#arrow)"
          />
        );
      })}
      {scene.steps.map((s, i) => {
        const { x, y } = pos(s.id);
        return (
          <g
            key={s.id}
            role="button"
            data-teacher-pointer={pointerId === s.id ? "node" : undefined}
            tabIndex={0}
            aria-label={plain(s.label)}
            onClick={() => select(s.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter") select(s.id);
            }}
          >
            <circle
              cx={x}
              cy={y}
              r={17}
              fill={stepId === s.id ? "#365b40" : "#e0ead8"}
              stroke="#76916e"
            />
            <text
              x={x}
              y={y + 4}
              textAnchor="middle"
              fill={stepId === s.id ? "white" : "#365b40"}
            >
              {i + 1}
            </text>
            <title>{plain(s.label)}</title>
          </g>
        );
      })}
    </svg>
  );
}
