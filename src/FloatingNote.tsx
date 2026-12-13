import { placeNote } from "./note-placement";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The board owns the overlay so nested maps and source panes can't clip it.
export function FloatingNote({ children }: { children: ReactNode }) {
  const origin = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const [board, setBoard] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setBoard(origin.current?.closest<HTMLElement>(".board") ?? null);
  }, []);
  useLayoutEffect(() => {
    const el = note.current;
    const stage = origin.current?.closest(".stageMap,.spotlight");
    if (!board || !stage || !el) return;
    const rail = board.closest(".floatingChat")?.querySelector(".rail");
    const place = () => {
      const box = board.getBoundingClientRect();
      const target =
        stage.querySelector("[data-teacher-pointer]") ??
        stage.querySelector('[aria-pressed="true"]');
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
      const bounds = {
        left: Math.max(box.left, railEdge) + 8,
        top: box.top + 8,
        right: box.right - 8,
        bottom: box.bottom - 8,
      };
      const obstacles = Array.from(
        board.querySelectorAll(
          ".teachingMap,.flowFrame,.source,.boardNav,.subject,.materialBar,.scene h2,.kicker,.scenario,.playbar,.stepControls,.evidence,[data-teacher-pointer]",
        ),
        (node) => node.getBoundingClientRect(),
      ).filter(
        (r) => r.width && r.height && r.bottom > box.top && r.top < box.bottom,
      );
      const anchor = row ?? stage.getBoundingClientRect();
      el.removeAttribute("data-compact");
      el.removeAttribute("data-parked");
      let pos =
        el.scrollHeight <= el.clientHeight + 1
          ? placeNote(
              bounds,
              anchor,
              obstacles,
              el.offsetWidth,
              el.offsetHeight,
            )
          : undefined;
      if (!pos) {
        el.setAttribute("data-compact", "");
        pos = placeNote(
          bounds,
          anchor,
          obstacles,
          el.offsetWidth,
          el.offsetHeight,
        );
      }
      // When the entire viewport is occupied, park in the logo slot.
      el.toggleAttribute("data-parked", !pos);
      el.style.transform = pos
        ? `translate(${pos.x - box.left}px,${pos.y - box.top}px)`
        : "none";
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
  }, [board, children]);
  // The bubble passes pointer events to the diagram. Detect hover geometrically.
  useLayoutEffect(() => {
    const el = note.current;
    if (!el) return;
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const b = el.getBoundingClientRect();
      el.toggleAttribute(
        "data-peek",
        e.clientX >= b.left &&
          e.clientX <= b.right &&
          e.clientY >= b.top &&
          e.clientY <= b.bottom,
      );
    };
    const clear = () => el.removeAttribute("data-peek");
    document.addEventListener("pointermove", hover);
    document.documentElement.addEventListener("pointerleave", clear);
    return () => {
      document.removeEventListener("pointermove", hover);
      document.documentElement.removeEventListener("pointerleave", clear);
    };
  }, [board]);
  return (
    <>
      <span hidden ref={origin} />
      {board &&
        createPortal(
          <div ref={note} className="nearNote noteBody floatingNote">
            {children}
          </div>,
          board,
        )}
    </>
  );
}
