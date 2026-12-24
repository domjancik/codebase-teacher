import { createPortal } from "react-dom";
import { guideMaterial, stepPassage } from "./guide-focus";
import { ConfigExamples, useConfigExamples } from "./ConfigExamples";
import { FloatingNote } from "./FloatingNote";
import { lessonFields } from "./location";
import { ScenePanel, type Ask, type Walk, type Seek } from "./ScenePanel";
import {
  routeFor,
  materialsFor,
  restorePositions,
  encodePositions,
  type Position,
} from "../shared/presentation";

import { evidenceBasis } from "../shared/evidence";
import { request } from "./api";
import "./workspace.css";
import { plain } from "./Inline";
import "./pointer.css";
import { pointerTrack } from "./teacher-pointer";
import type { SpokenCue } from "./voice";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookOpen, X, MousePointer2, Pin } from "lucide-react";
import type { Lesson, BoardScene } from "../shared/types";
import { Source } from "./BoardSource";
const pointerPreference = "teacher.board.pointer";
type BoardProps = {
  onWalk?: Walk;
  seek?: Seek;
  onInterrupt?: () => void;
  l: Lesson;
  openScene?: { id: string } | null;
  spokenCue?: SpokenCue | null;
  onAsk?: Ask;
  teacher?: React.ReactNode;
  caption?: React.ReactNode;
  restingCaption?: React.ReactNode;
};

function startAt(scene: BoardScene, l: Lesson): Position {
  const saved = l.view?.scene === scene.id ? l.view : undefined;
  const path =
    saved?.scenario ??
    Math.max(
      0,
      scene.scenarios?.findIndex((s) => s.steps.includes(saved?.step ?? "")) ??
        0,
    );
  const index = scene.flow
    ? (saved?.stop ??
      scene.flow.findIndex((s) => scene.steps[s.claim]?.id === saved?.step))
    : routeFor(scene, path).steps.findIndex((s) => s.id === saved?.step);
  return { path, index: Math.max(0, index) };
}

export function Board({
  l,
  openScene,
  spokenCue,
  onAsk,
  teacher,
  caption,
  restingCaption,
  onInterrupt,
  seek,
  onWalk,
}: BoardProps) {
  const [pointerEnabled, setPointerEnabled] = useState(() => {
    try {
      return localStorage.getItem(pointerPreference) !== "off";
    } catch {
      return true;
    }
  });
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    if (spokenCue) setBrowsing(false);
  }, [spokenCue]);
  const [manual, setManual] = useState(l.view?.pinned ? l.view.scene : "");
  const [pins, setPins] = useState(() =>
    materialsFor(l, l.view?.materials ?? []),
  );
  const [positions, setPositions] = useState<Record<string, Position>>(() => {
    const saved = restorePositions(l.board, pins, l.view?.positions ?? "");
    // Keep the linked stop when the first live snapshot carries an older saved view.
    const linked = l.board.find((scene) => scene.id === l.view?.scene);
    if (linked) saved[linked.id] = startAt(linked, l);
    return saved;
  });
  const at = encodePositions(positions, pins);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openScene) {
      setBrowsing(true);
      setManual(openScene.id);
    }
  }, [openScene]);
  const speaking = spokenCue
    ? l.partial?.id === spokenCue.messageId
      ? l.partial
      : l.messages.find((m) => m.id === spokenCue.messageId)
    : undefined;
  const primary =
    l.board.find((s) => s.id === manual) ??
    (pins.includes("scene:" + speaking?.sceneId)
      ? undefined
      : l.board.find((s) => s.id === speaking?.sceneId)) ??
    l.board[0];
  const narrated = l.board.find((s) => s.id === speaking?.sceneId) ?? primary;
  const track = useMemo(
    () =>
      speaking && narrated
        ? pointerTrack(speaking, narrated, l.evidence, l.target.head)
        : undefined,
    [speaking, narrated, l.evidence, l.target.head],
  );
  const cue = spokenCue ? track?.get(spokenCue.index) : undefined;
  const target = pointerEnabled ? cue : undefined;
  const pos = (scene: BoardScene) => positions[scene.id] ?? startAt(scene, l);
  function move(scene: BoardScene, p: Position) {
    setPositions((old) => ({ ...old, [scene.id]: p }));
  }
  function speakingPosition(scene: BoardScene) {
    const initial = pos(scene);
    if (scene !== narrated || !cue?.stepId) return initial;
    let path = speaking?.scenario ?? initial.path;
    if (!routeFor(scene, path).steps.some((s) => s.id === cue.stepId)) {
      path =
        scene.scenarios?.findIndex((s) => s.steps.includes(cue.stepId!)) ?? -1;
    }
    const index = scene.flow
      ? (cue.flowIndex ??
        scene.flow.findIndex((s) => scene.steps[s.claim].id === cue.stepId))
      : routeFor(scene, path).steps.findIndex((s) => s.id === cue.stepId);
    return index < 0 ? initial : { path, index };
  }
  const live = narrated && speakingPosition(narrated);
  useEffect(() => {
    if (narrated && cue?.stepId && live) move(narrated, live);
  }, [narrated?.id, live?.index, live?.path, cue?.stepId]);
  const position = primary && speakingPosition(primary);
  const stop = primary?.flow ? position.index : undefined;
  const scenario = primary?.scenarios?.length ? position.path : undefined;
  const shownStep =
    primary &&
    (primary.flow
      ? primary.steps[primary.flow[position.index]?.claim]
      : routeFor(primary, scenario).steps[position.index]
    )?.id;
  const preview = primary?.id.startsWith("draft-");
  const examples = useConfigExamples(l, primary);
  useEffect(() => {
    if (!primary || !shownStep || preview) return;
    const view = {
      scene: primary.id,
      step: shownStep,
      pinned: !!manual,
      materials: pins,
      positions: at,
      stop,
      scenario,
    };
    lessonFields(l.id, {
      scene: primary.id,
      step: shownStep,
      pin: manual ? "1" : undefined,
      report: undefined,
      materials: pins.join(","),
      at,
      scenario: scenario?.toString(),
      stop: stop?.toString(),
    });
    const timer = setTimeout(
      () => void request("lessons/" + l.id + "/view", view).catch(() => {}),
      100,
    );
    return () => clearTimeout(timer);
  }, [primary?.id, shownStep, preview, manual, pins, at, stop, scenario, l.id]);
  function pin(key: string) {
    setPins((old) => (old.includes(key) ? old : [...old, key]));
  }
  const activeMessage =
    (speaking?.sceneId === narrated?.id ? speaking : undefined) ??
    (l.partial?.sceneId === primary?.id ? l.partial : undefined) ??
    l.messages
      .slice()
      .reverse()
      .find(
        (m) =>
          m.role === "teacher" &&
          !m.failure &&
          !m.superseded &&
          m.sceneId === primary?.id &&
          (m.scenario ?? 0) === (scenario ?? 0),
      );
  const passage = useMemo(
    () => primary && stepPassage(primary, shownStep, stop, activeMessage),
    [primary, shownStep, stop, activeMessage],
  );
  const suggested = useMemo(
    () =>
      (activeMessage?.materials ?? []).map((key) => {
        const ref = l.evidence.find((e) => "source:" + e.id === key);
        if (
          !ref ||
          ref.kind !== "guide" ||
          activeMessage?.sceneId !== primary?.id
        )
          return key;
        return "source:" + guideMaterial(ref, passage, l.evidence).id;
      }),
    [activeMessage, primary, passage, l.evidence],
  );
  const extras = materialsFor(l, [
    ...pins,
    ...suggested.filter((k) => !dismissed.includes(activeMessage!.id + k)),
    ...(manual && narrated && primary !== narrated && target
      ? ["scene:" + narrated.id]
      : []),
  ]).filter(
    (k) =>
      k !== "scene:" + primary?.id &&
      !(primary && "source" in primary && k === "source:" + primary.source),
  );
  const spotlight =
    target?.source && extras.includes("source:" + target.source)
      ? target.source
      : target &&
        suggested
          .map((k) =>
            l.evidence.find(
              (e) => e.kind === "guide" && "source:" + e.id === k,
            ),
          )
          .find(
            (e) =>
              e &&
              extras.includes("source:" + e.id) &&
              target.evidence.includes(e.id),
          )?.id;
  const [bubble, setBubble] = useState<HTMLDivElement | null>(null);
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const dot = marker.current;
    const board = body.current;
    const element =
      board?.querySelector(".spotlight [data-teacher-pointer]") ??
      board?.querySelector("[data-teacher-pointer]");
    if (!dot || !board) return;
    if (!target || !element) {
      dot.removeAttribute("data-active");
      return;
    }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const viewport = board.closest(".boardScroll");
    const inner = element.closest(".teachingMap,.flowFrame");
    if (inner && inner.scrollHeight > inner.clientHeight) {
      const row = element.getBoundingClientRect(),
        bounds = inner.getBoundingClientRect();
      if (row.top < bounds.top || row.bottom > bounds.bottom)
        inner.scrollTop +=
          row.top - bounds.top - (bounds.height - row.height) / 2;
    }
    const item = element.getBoundingClientRect();
    const stage = element.closest(".stageMap,.spotlight");
    const adjacent = stage?.querySelector<HTMLElement>(".nearNote");
    const together =
      adjacent &&
      adjacent.offsetTop > 0 &&
      stage &&
      stage.clientHeight <= (viewport?.clientHeight ?? 0)
        ? stage.getBoundingClientRect()
        : item;
    if (viewport && (!manual || speaking?.pointing)) {
      const area = viewport.getBoundingClientRect();
      if (
        item.height &&
        (together.bottom > area.bottom || together.top < area.top)
      ) {
        viewport.scrollBy({
          top:
            together.top -
            area.top -
            Math.max(12, (area.height - together.height) / 2),
          behavior: reduced ? "instant" : "smooth",
        });
      }
    }
    const pre = element.closest("pre") ?? inner;
    const place = () => {
      const bounds = board.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const clip = pre?.getBoundingClientRect();
      const x = (element.closest("pre") ? clip!.left : box.left) - bounds.left;
      const y = box.top - bounds.top + Math.min(36, box.height / 2);
      dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      dot.toggleAttribute(
        "data-active",
        !!box.height &&
          (!clip ||
            (box.bottom > clip.top &&
              box.top < clip.bottom &&
              box.left < clip.right &&
              box.right > clip.left)),
      );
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
  }, [
    target,
    manual,
    speaking?.pointing,
    primary?.id,
    scenario,
    pins,
    spotlight,
    examples,
  ]);
  if (!primary)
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
  const presenterScene =
    target && extras.includes("scene:" + narrated?.id) ? narrated : primary;
  function selectScene(id: string) {
    setBrowsing(true);
    setManual(id);
  }
  function panel(scene: BoardScene) {
    const p = speakingPosition(scene);
    const focus = narrated === scene ? target : undefined;
    return (
      <ScenePanel
        key={scene.id}
        scene={scene}
        l={l}
        p={p}
        focus={focus}
        bubble={
          teacher && !spotlight && presenterScene === scene ? bubble : null
        }
        caption={!spotlight && presenterScene === scene ? caption : undefined}
        restingCaption={!browsing && presenterScene === scene && restingCaption}
        change={(next) => {
          setBrowsing(true);
          if (scene === narrated && speaking) onInterrupt?.();
          move(scene, next);
        }}
        pin={pin}
        pins={pins}
        select={selectScene}
        onAsk={
          onAsk &&
          ((id, step, label, expand) => {
            if (expand) {
              pin("scene:" + scene.id);
              setManual("");
            }
            onAsk(id, step, label, expand);
          })
        }
        seek={seek}
        onWalk={onWalk}
      />
    );
  }
  return (
    <div className="boardBody studio" ref={body}>
      {teacher && (
        <FloatingNote teacher={teacher} contextual={!!target}>
          {/* Keep this host portal-only. Direct text updates can otherwise
              clear a step note mounted here during the same React commit. */}
          <div className="nearNote" ref={setBubble} />
          {bubble && caption && createPortal(
            <div className="captions" aria-live="polite">{caption}</div>, bubble,
          )}
        </FloatingNote>
      )}
      {pointerEnabled && (
        <span className="teacherMarker" ref={marker} aria-hidden="true" />
      )}
      <div className="boardNav">
        <select
          aria-label="Board scene"
          value={primary.id}
          onChange={(e) => selectScene(e.target.value)}
        >
          {l.board.map((s) => (
            <option
              disabled={s.id.startsWith("draft-")}
              key={s.id}
              value={s.id}
            >
              {plain(s.title)}
            </option>
          ))}
        </select>
        <button
          className="quiet pointerToggle"
          aria-pressed={pointerEnabled}
          onClick={() => {
            setPointerEnabled(!pointerEnabled);
            try {
              localStorage.setItem(
                pointerPreference,
                pointerEnabled ? "off" : "on",
              );
            } catch {}
          }}
        >
          <MousePointer2 size={15} />
          Teacher pointer
        </button>
        <button
          disabled={!!preview}
          className="quiet"
          onClick={() => setManual(manual ? "" : primary.id)}
        >
          <Pin size={15} />
          {manual ? "Follow teacher" : "Pin scene"}
        </button>
        <select
          aria-label="Add material"
          value=""
          onChange={(e) => pin(e.target.value)}
        >
          <option value="" disabled>
            ＋ Add material
          </option>
          <optgroup label="Lesson scenes">
            {l.board.map((s) => (
              <option
                key={s.id}
                disabled={
                  s.id.startsWith("draft-") || pins.includes("scene:" + s.id)
                }
                value={"scene:" + s.id}
              >
                {s.id === primary.id ? "Keep on board · " : ""}
                {plain(s.title)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Pinned evidence">
            {l.evidence.map((e) => (
              <option
                key={e.id}
                disabled={pins.includes("source:" + e.id)}
                value={"source:" + e.id}
              >
                {evidenceBasis(e)} · {e.repository && e.repository.split("/").at(-1)+" · "}{e.path} · L{e.start}–{e.end}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      {pins.includes("scene:" + primary.id) && (
        <button
          className="quiet"
          onClick={() =>
            setPins(pins.filter((k) => k !== "scene:" + primary.id))
          }
        >
          Kept on board · Remove
        </button>
      )}
      <div className="materialGrid">
        <div className="primaryMaterial">{panel(primary)}</div>
        {extras.map((key) => {
          const scene = l.board.find((s) => "scene:" + s.id === key);
          const ref = l.evidence.find((e) => "source:" + e.id === key);
          return (
            <section
              className={
                "material" + (ref && ref.id === spotlight ? " spotlight" : "")
              }
              key={key}
            >
              <div className="materialBar">
                {scene && (
                  <button
                    onClick={() => {
                      pin("scene:" + primary.id);
                      selectScene(scene.id);
                    }}
                  >
                    Make primary
                  </button>
                )}
                {!pins.includes(key) && (
                  <button onClick={() => pin(key)}>Keep on board</button>
                )}
                <button
                  aria-label={"Remove " + (scene?.title ?? ref?.path)}
                  onClick={() => {
                    if (scene === narrated && speaking) onInterrupt?.();
                    setPins(pins.filter((k) => k !== key));
                    if (activeMessage)
                      setDismissed((old) => [...old, activeMessage.id + key]);
                  }}
                >
                  <X size={14} />
                  Remove
                </button>
              </div>
              {scene && panel(scene)}
              {ref && (
                <Source
                  e={ref}
                  selected={
                    passage?.evidence.includes(ref.id)
                      ? passage.label
                      : undefined
                  }
                  focus={
                    !spotlight || ref.id === spotlight ? target : undefined
                  }
                />
              )}
              {ref && ref.id === spotlight && !teacher && caption && (
                <div className="captions">{caption}</div>
              )}
            </section>
          );
        })}
        {!!examples?.length && (
          <ConfigExamples
            examples={examples}
            active={(narrated === primary && target?.stepId) || shownStep}
            pointing={!!target && narrated === primary && !!target.stepId}
          />
        )}
      </div>
    </div>
  );
}
