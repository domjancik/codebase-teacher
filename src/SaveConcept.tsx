import { useEffect, useState } from "react";
import { BookmarkPlus } from "lucide-react";
import type { Concept } from "../shared/types";

export type SelectionKey = Omit<Concept, "context">;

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
  const rect = range.getBoundingClientRect();
  return {
    messageId: reply.dataset.reply,
    cue: Number(cue),
    start,
    term,
    top: rect.top > 65 ? rect.top - 48 : rect.bottom + 6,
    left: Math.max(8, Math.min(innerWidth - 190, rect.left)),
  };
}

export function SaveConcept({
  save,
}: {
  save: (selection: SelectionKey) => void;
}) {
  const [selected, setSelected] = useState<ReturnType<typeof selectedTerm>>();
  useEffect(() => {
    const update = () => setSelected(selectedTerm());
    const clear = () => setSelected(undefined);
    document.addEventListener("selectionchange", update);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    return () => {
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
    };
  }, []);
  if (!selected) return null;
  const { left, top, ...key } = selected;
  return (
    <button
      className="saveConcept"
      style={{ top, left }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        save(key);
        window.getSelection()?.removeAllRanges();
        setSelected(undefined);
      }}
    >
      <BookmarkPlus size={16} /> Save for later
    </button>
  );
}
