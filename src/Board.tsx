import { request } from "./api";
import "./diagram.css";
import { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Code2,
  GitBranch,
  Layers3,
  Link2,
  Pause,
  Pin,
  Play,
  Workflow,
} from "lucide-react";
import type { Lesson, BoardScene, EvidenceRef } from "../shared/types";
function Source({ e }: { e: EvidenceRef }) {
  const lines = e.text.split("\n");
  return (
    <section className="source">
      <header>
        <Code2 size={15} />
        <b>{e.path}</b>
        <small>
          {(e.anchorRevision ?? e.revision)?.slice(0, 8) ?? "Context"}
        </small>
      </header>
      <pre>
        {lines.map((line, i) => (
          <div
            key={i}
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
export function Board({ l, openScene }: { l: Lesson; openScene?: { id: string } | null }) {
  const [manual, setManual] = useState(l.view?.pinned ? l.view.scene : ""),
    [step, setStep] = useState(0),
    [play, setPlay] = useState(false),
    [source, setSource] = useState(""),
    [scenario, setScenario] = useState("");
  useEffect(() => {
    if (openScene) setManual(openScene.id);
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
  }, [scene?.id, l.id]);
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
    if (!scene || !shownStep) return;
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
  }, [scene?.id, shownStep, manual, l.id]);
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
  const current = visibleSteps[step] ?? visibleSteps[0],
    chosen = l.evidence.find((e) => e.id === source),
    code =
      "source" in scene ? l.evidence.find((e) => e.id === scene.source) : null;
  function select(s: BoardScene) {
    setManual(s.id);
    setStep(0);
    setPlay(false);
  }
  return (
    <div className="boardBody">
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
              {s.title} · {s.type}
            </option>
          ))}
        </select>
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
          {scene.type} scene <span>· {scene.freshness}</span>
        </div>
        <h2>{scene.title}</h2>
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
        {scene.type === "graph" && (
          <Graph
            scene={scene}
            stepId={current?.id}
            select={(id) => {
              const index = visibleSteps.findIndex((s) => s.id === id);
              if (index >= 0) {
                setManual(scene.id);
                setStep(index);
                setSource(visibleSteps[index].evidence[0]);
              }
            }}
          />
        )}
        {code ? (
          <Source e={code} />
        ) : (
          <div className={"steps " + scene.type}>
            {visibleSteps.map((s, i) => (
              <button
                className={step === i ? "selected" : ""}
                key={s.id}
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
                {s.kind && <small className="kind">{s.kind}</small>}
                {s.label}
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
          {(current?.evidence ?? scene.evidence).map((id) => {
            const e = l.evidence.find((e) => e.id === id);
            return (
              e && (
                <button key={id} onClick={() => setSource(id)}>
                  <Link2 size={13} />
                  {e.path}
                  {e.start ? " · L" + e.start + "–" + e.end : ""}
                </button>
              )
            );
          })}
        </div>
        {chosen && chosen.id !== code?.id && <Source e={chosen} />}
      </div>
    </div>
  );
}

function Graph({
  scene,
  stepId,
  select,
}: {
  scene: Extract<BoardScene, { type: "graph" }>;
  stepId?: string;
  select: (id: string) => void;
}) {
  if (scene.steps.some((s) => s.node)) {
    const node = (id: string) => {
      const step = scene.steps.find((s) => s.id === id)!;
      return (
        <button type="button" aria-pressed={step.id === stepId}
          onClick={() => select(step.id)} title={step.label}>
          {step.node || step.label}
        </button>
      );
    };
    const incoming = new Set(scene.edges.map((e) => e.to));
    return (
      <div className="relationshipDiagram" aria-label={scene.title} role="group">
        {scene.steps.map((s) => {
          const edges = scene.edges.filter((e) => e.from === s.id);
          if (!edges.length && incoming.has(s.id)) return null;
          return (
            <div className="relationshipGroup" key={s.id}>
              {node(s.id)}
              {edges.length > 0 && <ul>
                {edges.map((edge, i) => (
                  <li key={i}>
                    <span>{edge.label || "connects to"} <b aria-hidden="true">→</b></span>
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
            stroke="#6a8869"
            strokeWidth="2"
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
            tabIndex={0}
            aria-label={s.label}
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
            <title>{s.label}</title>
          </g>
        );
      })}
    </svg>
  );
}
