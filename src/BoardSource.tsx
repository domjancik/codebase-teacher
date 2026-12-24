import { guideFocus, guideSentence } from "./guide-focus";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { MousePointer2, Code2, Link2 } from "lucide-react";
import { evidenceBasis } from "../shared/evidence";
import type { EvidenceRef } from "../shared/types";
import { pointerLine, type PointerTarget } from "./teacher-pointer";

export function Source({
  e,
  focus,
  selected,
}: {
  e: EvidenceRef;
  focus?: PointerTarget;
  selected?: string;
}) {
  const [split, setSplit] = useState(false);
  const pointing = focus?.evidence.includes(e.id);
  const highlighted = useMemo(() => {
    const lines = new Set<number>();
    if (e.kind === "guide" && selected) {
      const best = guideFocus(e.text, selected);
      if (best) {
        lines.add(best.index);
        return lines;
      }
    }
    if (!focus && selected) {
      for (const match of selected.matchAll(
        /[“"]([^"”\n]{12,})[”"]|`([^`\n]+)`/g,
      )) {
        const index = pointerLine(e.text.replace(/\*\*|`/g, ""), [
          (match[1] ?? match[2]).replace(/\*\*/g, ""),
        ]);
        if (index !== undefined) lines.add(index);
      }
    }
    if (focus && pointing) {
      const exact = pointerLine(e.text, focus.literals);
      if (exact !== undefined) lines.add(exact);
      for (const quote of focus.quotes ?? []) {
        const index = pointerLine(e.text.replace(/\*\*|`/g, ""), [quote]);
        if (index !== undefined) lines.add(index);
      }
    }
    return lines;
  }, [e.kind, e.text, focus, pointing, selected]);
  const lineIndex = highlighted.values().next().value;
  const [expanded, setExpanded] = useState(false);
  const focused = e.kind === "guide" && lineIndex !== undefined;
  const compact = focused && !expanded;
  const lineNumber = focused ? e.start + lineIndex : undefined;
  const sourceUrl =
    lineNumber && e.url?.includes("#L")
      ? e.url.replace(/#L.*$/, "#L" + lineNumber)
      : e.url;
  const pre = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const viewport = pre.current;
    if (!viewport || lineIndex === undefined) return;
    const row = viewport
      .querySelector("[data-selected-line]")
      ?.getBoundingClientRect();
    const area = viewport.getBoundingClientRect();
    if (row && (row.top < area.top || row.bottom > area.bottom)) {
      viewport.scrollTop +=
        row.top - area.top - Math.max(0, (area.height - row.height) / 2);
    }
  }, [e.id, lineIndex, split, compact]);
  const lines = e.text.split("\n");
  const sentence =
    focused && selected ? guideSentence(lines[lineIndex], selected) : undefined;
  return (
    <section
      className="source"
      data-kind={e.kind}
      data-teacher-pointer={
        pointing && lineIndex === undefined ? "excerpt" : undefined
      }
    >
      <header>
        {pointing ? (
          <MousePointer2 size={15} aria-label="Teacher pointer" />
        ) : (
          <Code2 size={15} />
        )}
        <b>{e.repository && e.repository.split("/").at(-1)+" · "}{e.path}</b>
        {e.kind === "diff" && (
          <button aria-pressed={split} onClick={() => setSplit(!split)}>
            {split ? "Unified" : "Before / after"}
          </button>
        )}{" "}
        <span>{evidenceBasis(e)}</span>
        <small>
          {e.freshness} ·
          {(e.anchorRevision ?? e.revision)?.slice(0, 8) ?? "Context"}
        </small>
      </header>
      {split && (
        <div className="diffLabels">
          <span>Before</span>
          <span>After</span>
        </div>
      )}
      {focused && (
        <div className="passageBar">
          <strong>Line {lineNumber}</strong>
          <button
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Focus line" : "Show context"}
          </button>
        </div>
      )}
      <pre ref={pre} className={split ? "splitDiff" : ""}>
        {lines.map(
          (line, i) =>
            (!compact || highlighted.has(i)) && (
              <div
                key={i}
                data-selected-line={highlighted.has(i) || undefined}
                data-teacher-pointer={
                  pointing && highlighted.has(i) ? "line" : undefined
                }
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
                {!split && <i>{e.kind === "diff" ? "" : e.start + i}</i>}
                {split && !line.startsWith("+") && <code>{line}</code>}
                {(!split || !line.startsWith("-")) && (
                  <code>
                    {sentence && i === lineIndex ? (
                      <>
                        {compact
                          ? line.startsWith(sentence)
                            ? ""
                            : "… "
                          : line.slice(0, line.indexOf(sentence))}
                        <mark>{sentence}</mark>
                        {compact
                          ? line.endsWith(sentence)
                            ? ""
                            : " …"
                          : line.slice(
                              line.indexOf(sentence) + sentence.length,
                            )}
                      </>
                    ) : (
                      line
                        .split(
                          /(\b(?:return|await|async|function|const|class|if|else|export|import|def|raise|throw|true|false)\b|"[^"]*"|'[^']*')/g,
                        )
                        .map((s, j) => (
                          <span key={j} className={j % 2 ? "token" : ""}>
                            {s}
                          </span>
                        ))
                    )}
                  </code>
                )}
              </div>
            ),
        )}
      </pre>
      {sourceUrl && (
        <a href={sourceUrl} target="_blank" rel="noreferrer">
          <Link2 size={13} />
          Open pinned source
        </a>
      )}
    </section>
  );
}
