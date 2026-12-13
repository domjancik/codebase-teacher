import { placeNote } from "./note-placement";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Pose = { x: number; y: number; size: number };

function moveTeacher(el: HTMLElement, figure: HTMLElement, from: Pose, to: Pose) {
  const dx = from.x - to.x, dy = from.y - to.y;
  const timing = {
    duration: Math.min(850, 360 + Math.hypot(dx, dy) * 0.55),
    easing: "cubic-bezier(.25,.55,.25,1)",
  };
  const travel = el.animate([
    { transform: `translate(${dx}px,${dy}px)` },
    { transform: "translate(0px,0px)" },
  ], timing);
  const resize = figure.animate([
    { transform: `scale(${from.size / to.size})` },
    { transform: "scale(1)" },
  ], timing);
  return { from, travel, resize };
}

// The board owns the overlay so nested maps and source panes can't clip it.
export function FloatingNote({
  children,
  teacher,
  contextual,
}: {
  children: ReactNode;
  teacher: ReactNode;
  contextual: boolean;
}) {
  const origin = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const [visiting, visit] = useState(contextual);
  const lastTarget = useRef<DOMRect | undefined>(undefined);
  const destination = useRef<Pose | undefined>(undefined);
  const motion = useRef<ReturnType<typeof moveTeacher> | undefined>(undefined);
  useLayoutEffect(() => {
    if (contextual) return visit(true);
    // Audio clips clear the spoken cue briefly between sentences.
    const timer = window.setTimeout(() => visit(false), 360);
    return () => window.clearTimeout(timer);
  }, [contextual]);
  const [board, setBoard] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setBoard(origin.current?.closest<HTMLElement>(".board") ?? null);
  }, []);
  useLayoutEffect(() => {
    const el = note.current;
    const stage = origin.current?.closest(".studio");
    if (!board || !stage || !el) return;
    const rail = board
      .closest(".floatingChat")
      ?.querySelector<HTMLElement>(".rail");
    const place = () => {
      const box = board.getBoundingClientRect();
      const target =
        stage.querySelector(".spotlight [data-teacher-pointer]") ??
        stage.querySelector("[data-teacher-pointer]");
      const row = target?.getBoundingClientRect();
      const railEdge = rail?.getBoundingClientRect().right ?? 0;

      rail?.toggleAttribute(
        "data-pointed-behind",
        !!row &&
          !!target?.hasAttribute("data-teacher-pointer") &&
          row.left < railEdge &&
          row.bottom > box.top &&
          row.top < box.bottom,
      );
      if (rail && row && rail.hasAttribute("data-pointed-behind")) {
        const rect = rail.getBoundingClientRect();
        rail.style.setProperty("--target-x", row.left - rect.left + "px");
        rail.style.setProperty(
          "--target-y",
          row.top + Math.min(36, row.height / 2) - rect.top + "px",
        );
      }
      const bounds = {
        left: Math.max(box.left, railEdge) + 8,
        top: box.top + 8,
        right: box.right - 8,
        bottom: box.bottom - 8,
      };
      const materials = ".configExamples,.teachingMap,.flowFrame,.source";
      const controls = ".boardNav,.subject,.materialBar,.scene h2,.kicker,.scenario,.playbar,.stepControls,.evidence";
      const obstacles: DOMRect[] = [], focused: DOMRect[] = [], protectedBoxes: DOMRect[] = [];
      for (const node of board.querySelectorAll(materials + "," + controls + ",[data-teacher-pointer]")) {
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height || rect.bottom <= box.top || rect.top >= box.bottom) continue;
        if (node.matches("[data-teacher-pointer]," + controls)) {
          protectedBoxes.push(rect);
        } else if (node.querySelector("[data-teacher-pointer]")) {
          focused.push(rect);
        }
        obstacles.push(rect);
      }
      if (row) lastTarget.current = row;
      const pointed = visiting && lastTarget.current;
      // Match the marker on tall rows, keeping the face slightly below it.
      const markerY = pointed ? pointed.top + Math.min(36, pointed.height / 2) + 12 : 0;
      const anchor = pointed
        ? { ...bounds, left: pointed.left, right: pointed.right, top: markerY, bottom: markerY }
        : bounds;
      const robot = el.querySelector<HTMLElement>(".floatingFigure");
      const teacher = el.querySelector<HTMLElement>(".lessonTeacher");
      if (!robot || !teacher) return;
      const center = () => ({
        x: teacher.offsetLeft + robot.offsetLeft + robot.offsetWidth / 2,
        y: teacher.offsetTop + robot.offsetTop + robot.offsetHeight / 2,
      });
      el.removeAttribute("data-compact");
      el.removeAttribute("data-parked");
      el.removeAttribute("data-solo");
      el.removeAttribute("data-narrow");
      const fit = (avoid = obstacles) => {
        // Animated scale contributes to scrollHeight. Check the unscaled
        // layout boxes so a shrinking figure cannot force compact mode.
        if (!el.hasAttribute("data-compact") && Array.from(el.children).some(child =>
          child instanceof HTMLElement && (child.offsetTop < 0 ||
            child.offsetTop + child.offsetHeight > el.clientHeight + 1)
        )) return;
        // The caption can change width between sentences. Keep the robot
        // anchored and use the entire overlay for collision checks.
        return placeNote(bounds, anchor, avoid, el.offsetWidth, el.offsetHeight,
          center(), pointed ? 5 : 10);
      };
      let pos = fit();
      // Keep the caption readable over a secondary material before borrowing
      // space inside the active diagram. Always clear controls and every highlight.
      if (!pos && el.querySelector(".nearNote:not(:empty)")) {
        const safe = [...protectedBoxes];
        if (pointed) {
          // Reserve the pointer dot and its halo even between spoken cues.
          safe.push(new DOMRect(pointed.left - 14, pointed.top - 10,
            pointed.width + 28, pointed.height + 20));
        }
        for (const avoid of [obstacles, [...safe, ...focused], safe]) {
          if (avoid !== obstacles) pos = fit(avoid);
          if (!pos) {
            el.setAttribute("data-narrow", "");
            pos = fit(avoid);
          }
          if (pos) break;
          el.removeAttribute("data-narrow");
        }
      }
      if (!pos && !visiting) {
        el.setAttribute("data-solo", "");
        pos = fit();
      }
      if (!pos) {
        el.setAttribute("data-compact", "");
        pos = fit();
      }
      // When the entire viewport is occupied, park in the logo slot.
      el.toggleAttribute("data-parked", !pos);
      // Keep the layout translation independent of the animated displacement.
      el.style.translate = pos
        ? `${pos.x - box.left}px ${pos.y - box.top}px`
        : "none";
      const originX = pos?.x ?? el.offsetLeft;
      const originY = pos?.y ?? el.offsetTop;
      const face = center();
      const next = { x: originX + face.x, y: originY + face.y, size: robot.offsetWidth };
      const last = destination.current;
      destination.current = next;
      if (!last || !next.size || (last.x === next.x && last.y === next.y && last.size === next.size)) return;

      // Layout may already have changed. Recover the displayed position from
      // the eased timeline so a new cue can redirect an unfinished glide.
      const flight = motion.current;
      const progress = flight?.travel.effect?.getComputedTiming().progress ?? 1;
      const remaining = 1 - progress;
      const start = flight ? {
        x: last.x + (flight.from.x - last.x) * remaining,
        y: last.y + (flight.from.y - last.y) * remaining,
        size: last.size + (flight.from.size - last.size) * remaining,
      } : last;
      flight?.travel.cancel();
      flight?.resize.cancel();
      motion.current = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? undefined
        : moveTeacher(el, robot, start, next);
    };
    place();
    const resize = new ResizeObserver(place);
    for (const node of [el, board, stage]) resize.observe(node);
    if (rail) resize.observe(rail);
    for (const panel of board.querySelectorAll(
      ".materialGrid,.stageMap,.subject,.boardNav",
    ))
      resize.observe(panel);
    board.addEventListener("scroll", place, true);
    return () => {
      rail?.removeAttribute("data-pointed-behind");
      resize.disconnect();
      board.removeEventListener("scroll", place, true);
    };
  }, [board, children, visiting]);
  return (
    <>
      <span hidden ref={origin} />
      {board &&
        createPortal(
          <div
            ref={note}
            className="noteBody floatingNote"
            data-position={visiting ? "context" : "home"}
          >
            {teacher}
            {children}
          </div>,
          board,
        )}
    </>
  );
}
