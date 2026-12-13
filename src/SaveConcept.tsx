import { definition } from "./glossary";
import { useEffect, useState, useLayoutEffect, useRef } from "react";
import { BookmarkPlus } from "lucide-react";
import type { Concept } from "../shared/types";

export type SelectionKey = Omit<Concept, "context">;

function locate(key: SelectionKey, rect: DOMRect) {
  const width = definition(key.term) ? 320 : 190;
  return {
    ...key,
    top: rect.top,
    bottom: rect.bottom,
    left: Math.max(8, Math.min(innerWidth - width - 8, rect.left)),
  };
}

function selectedTerm() {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const term = range.toString().trim();
  if (!term || term.length > 120) return;
  const element = (node: Node) =>
    node instanceof Element ? node : node.parentElement;
  const reply = element(range.commonAncestorContainer)?.closest<HTMLElement>(
    "[data-reply]",
  );
  if (!reply?.dataset.reply) return;
  const parts = Array.from(
    reply.querySelectorAll<HTMLElement>("[data-cue]"),
  ).filter((el) => range.intersectsNode(el));
  const cue = parts[0]?.dataset.cue;
  if (cue === undefined || parts.some((el) => el.dataset.cue !== cue)) return;
  const first = reply.querySelector(`[data-cue="${cue}"]`)!;
  const prefix = range.cloneRange();
  prefix.collapse(true);
  prefix.setStart(first, 0);
  const start = prefix.toString().length + range.toString().indexOf(term);
  return locate(
    { messageId: reply.dataset.reply, cue: Number(cue), start, term },
    range.getBoundingClientRect(),
  );
}

export function SaveConcept({
  save,
}: {
  save: (selection: SelectionKey) => void;
}) {
  const [selected, setSelected] = useState<ReturnType<typeof selectedTerm>>();
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = popup.current;
    if (!selected || !box) return;
    const h = box.offsetHeight;
    const y =
      selected.top > h + 16 ? selected.top - h - 8 : selected.bottom + 8;
    box.style.top = Math.max(6, Math.min(innerHeight - h - 6, y)) + "px";
  }, [selected]);
  useEffect(() => {
    // A click can dispatch a collapsed selectionchange after the popup opens.
    const update = () => {
      if (window.getSelection()?.isCollapsed === false) setSelected(selectedTerm());
    };
    const clear = () => setSelected(undefined);
    const activate = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === "Escape") clear();
        if (!["Enter", " "].includes(e.key)) return;
      }
      if (!(e.target instanceof Element) || popup.current?.contains(e.target))
        return;
      if (window.getSelection()?.isCollapsed === false) return;
      const el = e.target.closest<HTMLElement>("[data-term]");
      const messageId = el?.closest<HTMLElement>("[data-reply]")?.dataset.reply;
      const cue = el?.closest<HTMLElement>("[data-cue]")?.dataset.cue;
      if (!el || !messageId || cue === undefined || el.closest("a")) {
        if (e instanceof MouseEvent) clear();
        return;
      }
      e.preventDefault();
      setSelected(
        locate(
          {
            messageId,
            cue: Number(cue),
            start: Number(el.dataset.start),
            term: el.dataset.term!,
          },
          el.getBoundingClientRect(),
        ),
      );
    };
    document.addEventListener("click", activate);
    document.addEventListener("keydown", activate);
    document.addEventListener("selectionchange", update);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    return () => {
      document.removeEventListener("click", activate);
      document.removeEventListener("keydown", activate);
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
    };
  }, []);
  if (!selected) return null;
  const { left, top, bottom, ...key } = selected;
  const meaning = definition(key.term);
  return (
    <div
      ref={popup}
      className={meaning ? "termPopup hasMeaning" : "termPopup"}
      style={{ top, left }}
    >
      {meaning && (
        <div role="status">
          <button
            className="closeMeaning"
            aria-label="Close explanation"
            onClick={() => setSelected(undefined)}
          >
            ×
          </button>
          <strong>{key.term}</strong>
          <p>{meaning}</p>
        </div>
      )}
      <button
        className="saveConcept"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          save(key);
          window.getSelection()?.removeAllRanges();
          setSelected(undefined);
        }}
      >
        <BookmarkPlus size={16} /> Save for later
      </button>
    </div>
  );
}
