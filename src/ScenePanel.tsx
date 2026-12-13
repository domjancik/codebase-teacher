import { TeachingMap } from "./TeachingMap";
import { Flow } from "./Flow";
import { Source } from "./BoardSource";
import { evidenceBasis } from "../shared/evidence";
import { layoutFor, routeFor, type Position } from "../shared/presentation";
import { Inline, StepText, plain } from "./Inline";
import { pointerTrack, type PointerTarget } from "./teacher-pointer";
import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Layers3,
  Link2,
  Play,
  Pause,
  Workflow,
} from "lucide-react";
import type { Lesson, BoardScene } from "../shared/types";

export type Ask = (
  scene: string,
  step: string,
  label: string,
  expand: boolean,
) => void;
export type Walk = (scene: string, scenario: number) => void;
export type Seek = (id: string, index: number) => void;

export function ScenePanel({
  scene,
  l,
  p,
  focus,
  teacher,
  caption,
  change,
  pin,
  pins,
  select,
  onAsk,
  seek,
  onWalk,
}: {
  scene: BoardScene;
  l: Lesson;
  p: Position;
  teacher?: React.ReactNode;
  focus?: PointerTarget;
  caption?: string;
  change: (p: Position) => void;
  pin: (key: string) => void;
  pins: string[];
  select: (id: string) => void;
  onAsk?: Ask;
  onWalk?: Walk;
  seek?: Seek;
}) {
  const [zoom, setZoom] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => setZoom(false), [p.path]);
  const { steps } = routeFor(scene, p.path);
  const count = scene.flow?.length ?? steps.length;
  const index = Math.min(p.index, count - 1);
  const current = scene.flow
    ? scene.steps[scene.flow[index].claim]
    : steps[index];
  const code =
    "source" in scene
      ? l.evidence.find((e) => e.id === scene.source)
      : undefined;
  const refs = [...new Set([...current.evidence, ...(focus?.evidence ?? [])])];
  const parent = l.board.find((s) => s.id === scene.parentId);
  const go = (i: number) => {
    setPlaying(false);
    change({ ...p, index: i });
  };
  const advance = useRef(change);
  advance.current = change;
  useEffect(() => {
    if (!playing) return;
    if (index >= count - 1 || focus || caption) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(
      () => advance.current({ path: p.path, index: index + 1 }),
      2400,
    );
    return () => clearTimeout(timer);
  }, [playing, index, p.path, count, focus, caption]);
  const container = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = container.current,
      note = detail.current;
    if (!root || !note) return;
    const align = () => {
      const anchor = root.querySelector<HTMLElement>(
        '[aria-pressed="true"],[data-teacher-pointer]',
      );
      if (!anchor) return;
      const sequence = anchor.closest(".sequence");
      if (sequence && sequence.clientWidth < sequence.scrollWidth) {
        const a = anchor.getBoundingClientRect(),
          b = sequence.getBoundingClientRect();
        if (a.left < b.left || a.right > b.right)
          sequence.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
      }
      const item = anchor.getBoundingClientRect(),
        area = root.getBoundingClientRect();
      const side = note.offsetLeft > 10;
      const scroll = anchor.closest(".teachingMap,.flowFrame");
      if (scroll && scroll.scrollHeight > scroll.clientHeight) {
        const r = scroll.getBoundingClientRect();
        if (item.top < r.top || item.bottom > r.bottom)
          scroll.scrollTop += item.top - r.top - (r.height - item.height) / 2;
      }
      const y = side
        ? Math.max(
            0,
            Math.min(
              area.height - note.offsetHeight,
              item.top - area.top + (item.height - note.offsetHeight) / 2,
            ),
          )
        : 0;
      note.style.setProperty("--offset", y + "px");
      const x = side
        ? 0
        : Math.max(
            0,
            Math.min(
              area.width - note.offsetWidth,
              item.left - area.left + (item.width - note.offsetWidth) / 2,
            ),
          );
      note.style.setProperty("--shift", x + "px");
    };
    align();
    const ro = new ResizeObserver(align);
    ro.observe(root);
    ro.observe(note);
    return () => ro.disconnect();
  }, [index, p.path, zoom, caption]);
  const original = scene.steps.findIndex((s) => s.id === current.id);
  const stop = scene.flow ? index : original;
  const message = useMemo(
    () =>
      l.messages
        .slice()
        .reverse()
        .find(
          (m) =>
            m.sceneId === scene.id &&
            !m.superseded &&
            m.role === "teacher" &&
            (m.scenario ?? 0) === p.path &&
            (!m.pointing || m.pointing.some((t) => t.stop === stop)),
        ),
    [l.messages, scene.id, p.path, stop],
  );
  const spokenLabel = message?.pointing
    ?.filter((t) => t.stop === stop)
    .map((t) => t.text)
    .join(" ");
  const shared = p.path > 0 && scene.scenarios?.[0].steps.includes(current.id);
  const incoming =
    scene.type === "graph" &&
    scene.edges.find(
      (e) => e.from === steps[index - 1]?.id && e.to === current.id,
    );
  const alternate = [
    scene.scenarios?.[p.path]?.name,
    incoming && incoming.label,
    current.node,
  ]
    .filter(Boolean)
    .join(" → ");
  const label = spokenLabel || (shared ? alternate : current.label);
  const playback = useMemo(
    () =>
      seek && message
        ? [...pointerTrack(message, scene, l.evidence, l.target.head)]
        : [],
    [seek, message, scene, l.evidence, l.target.head],
  );
  const start = playback.find(
    ([, t]) =>
      t.stepId === current.id &&
      (t.flowIndex === undefined || t.flowIndex === index),
  )?.[0];
  const layout = layoutFor(scene);
  const pick = (n: number) => {
    if (message && n === index && start !== undefined)
      seek?.(message.id, start);
    else go(n);
  };
  return (
    <section className="scene">
      <div className="kicker">
        <Workflow size={14} />
        {code ? scene.type : layout} · {scene.freshness}
      </div>
      <h2>
        <Inline text={scene.title} />
      </h2>
      {parent && (
        <button className="quiet" onClick={() => select(parent.id)}>
          ← {plain(parent.title)}
        </button>
      )}
      {!!scene.scenarios?.length && (
        <label className="scenario">
          Scenario
          <select
            value={p.path}
            onChange={(e) => {
              setPlaying(false);
              change({ path: +e.target.value, index: 0 });
            }}
          >
            {scene.scenarios.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
              </option>
            ))}
            <option value={-1}>All branches</option>
          </select>
        </label>
      )}
      <div
        ref={container}
        className={
          "stageMap " +
          (scene.flow ? "routeStage" : code ? "codeStage" : "nodeStage")
        }
      >
        {scene.flow ? (
          <Flow
            scene={scene}
            active={index}
            pointer={focus?.stepId}
            pointerIndex={focus?.stepId ? index : undefined}
            select={go}
          />
        ) : code ? (
          <Source e={code} focus={focus} />
        ) : (
          <TeachingMap
            scene={scene}
            steps={steps}
            index={index}
            pointer={focus?.stepId}
            select={go}
            evidence={l.evidence}
            zoom={zoom}
          />
        )}
        <div className="nearNote" ref={detail}>
          <div className="noteHeader">
            <small>
              Step {index + 1} of {count}
            </small>
            {message && start !== undefined && (
              <button onClick={() => pick(index)}>Listen from here</button>
            )}
          </div>
          <div className="noteBody">
            {teacher}
            {caption ? (
              <div className="captions" aria-live="polite">
                {caption}
              </div>
            ) : (
              layout !== "comparison" && <StepText text={label} />
            )}
          </div>
          {scene.type === "graph" && (
            <div className="nodeActions">
              {onAsk && (
                <>
                  <button
                    disabled={!!l.active}
                    onClick={() =>
                      onAsk(
                        scene.id,
                        current.id,
                        current.node || plain(current.label),
                        false,
                      )
                    }
                  >
                    Explain this node
                  </button>
                  <button
                    disabled={!!l.active}
                    onClick={() =>
                      onAsk(
                        scene.id,
                        current.id,
                        current.node || plain(current.label),
                        true,
                      )
                    }
                  >
                    Expand subsystem
                  </button>
                </>
              )}
              <button aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
                {zoom ? "Show full diagram" : "Focus connections"}
              </button>
            </div>
          )}
        </div>
      </div>
      {count > 1 && (
        <div className="playbar">
          {onWalk && (scene.flow || scene.type === "graph") && (
            <button
              className="walkRoute"
              disabled={!!l.active}
              onClick={() => {
                setPlaying(false);
                onWalk(scene.id, p.path);
              }}
            >
              Walk through
            </button>
          )}
          <button
            title="Previous step"
            disabled={!index}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            title={playing ? "Pause steps" : "Play steps"}
            disabled={!!focus}
            onClick={() => {
              if (!playing && index === count - 1) go(0);
              setPlaying(!playing);
            }}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <input
            aria-label="Scene step"
            type="range"
            min={0}
            max={count - 1}
            value={index}
            onChange={(e) => go(+e.target.value)}
          />
          <button
            title="Next step"
            disabled={index === count - 1}
            onClick={() => go(index + 1)}
          >
            <ChevronRight size={16} />
          </button>
          <small>
            {index + 1} / {count}
          </small>
        </div>
      )}
      <div className="evidence">
        <h3>
          <Layers3 size={16} />
          Evidence
        </h3>
        {refs.map((id) => {
          const e = l.evidence.find((e) => e.id === id);
          return (
            e && (
              <button
                key={id}
                onClick={() => pin("source:" + id)}
                disabled={pins.includes("source:" + id)}
                data-teacher-pointer={
                  !focus?.stepId && focus?.evidence.includes(id)
                    ? "reference"
                    : undefined
                }
              >
                <Link2 size={13} />
                {evidenceBasis(e)} · {e.path} · L{e.start}–{e.end}{" "}
                {pins.includes("source:" + id) ? "✓" : "＋"}
              </button>
            )
          );
        })}
      </div>
    </section>
  );
}
