import { placeNote } from "./note-placement";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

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
  const motion = useRef<Animation | undefined>(undefined);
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
      const obstacles = Array.from(
        board.querySelectorAll(
          ".configExamples,.teachingMap,.flowFrame,.source,.boardNav,.subject,.materialBar,.scene h2,.kicker,.scenario,.playbar,.stepControls,.evidence,[data-teacher-pointer]",
        ),
        (node) => node.getBoundingClientRect(),
      ).filter(
        (r) => r.width && r.height && r.bottom > box.top && r.top < box.bottom,
      );
      if (row) lastTarget.current = row;
      const pointed = visiting && lastTarget.current;
      // Match the marker on tall rows, keeping the face slightly below it.
      const markerY = pointed ? pointed.top + Math.min(36, pointed.height / 2) + 12 : 0;
      const anchor = pointed
        ? { ...bounds, left: pointed.left, right: pointed.right, top: markerY, bottom: markerY }
        : bounds;
      const previous = el.getBoundingClientRect();
      const previousTransform = el.style.transform;
      const wasParked = el.hasAttribute("data-parked");
      el.removeAttribute("data-compact");
      el.removeAttribute("data-parked");
      el.removeAttribute("data-solo");
      const fit = () => {
        if (!el.hasAttribute("data-compact") && el.scrollHeight > el.clientHeight + 1) return;
        // The caption can change width between sentences. Keep the robot
        // anchored and use the entire overlay for collision checks.
        const robot = el.querySelector<HTMLElement>(".floatingFigure");
        const teacher = el.querySelector<HTMLElement>(".lessonTeacher");
        const focus = robot && teacher && {
          x: teacher.offsetLeft + robot.offsetLeft + robot.offsetWidth / 2,
          y: teacher.offsetTop + robot.offsetTop + robot.offsetHeight / 2,
        };
        return placeNote(bounds, anchor, obstacles, el.offsetWidth, el.offsetHeight,
          focus || undefined, pointed ? 5 : 10);
      };
      let pos = fit();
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
      el.style.transform = pos
        ? `translate(${pos.x - box.left}px,${pos.y - box.top}px)`
        : "none";
      if (
        previousTransform &&
        (el.style.transform !== previousTransform || wasParked !== !pos)
      ) {
        motion.current?.cancel();
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const next = el.getBoundingClientRect();
        const left = Math.min(previous.left, next.left),
          right = Math.max(previous.right, next.right);
        const top = Math.min(previous.top, next.top),
          bottom = Math.max(previous.bottom, next.bottom);
        const clear =
          pos &&
          !wasParked &&
          !obstacles.some(
            (r) =>
              r.left < right &&
              r.right > left &&
              r.top < bottom &&
              r.bottom > top,
          );
        motion.current = clear
          ? el.animate(
              [
                {
                  transform: `translate(${previous.left - box.left}px,${previous.top - box.top}px)`,
                },
                { transform: el.style.transform },
              ],
              { duration: 520, easing: "cubic-bezier(.22,.75,.25,1)" },
            )
          : el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
      }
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
