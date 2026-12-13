import { useEffect } from "react";

// The teacher passes clicks through to the board, so it can't rely on :hover.
export function usePointerReveal(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const selector = ".floatingNote, .floatingChat .rail, .presenter:not(.min)";
    let frame = 0;
    let pointer: PointerEvent | undefined;
    function update() {
      frame = 0;
      if (!pointer) return;
      const { clientX, clientY } = pointer;
      for (const el of document.querySelectorAll<HTMLElement>(selector)) {
        const box = el.getBoundingClientRect();
        const x = clientX - box.left,
          y = clientY - box.top;
        const inside = x >= 0 && x < box.width && y >= 0 && y < box.height;
        el.toggleAttribute("data-peek", inside);
        if (inside) {
          el.style.setProperty("--peek-x", x + "px");
          el.style.setProperty("--peek-y", y + "px");
        }
      }
    }
    function clear() {
      pointer = undefined;
      document
        .querySelectorAll("[data-peek]")
        .forEach((el) => el.removeAttribute("data-peek"));
    }
    function move(event: PointerEvent) {
      if (event.pointerType !== "mouse") return clear();
      pointer = event;
      if (!frame) frame = requestAnimationFrame(update);
    }
    document.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", clear);
    window.addEventListener("blur", clear);
    return () => {
      cancelAnimationFrame(frame);
      clear();
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", clear);
      window.removeEventListener("blur", clear);
    };
  }, [enabled]);
}
