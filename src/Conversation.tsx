import { ArrowDown, ChevronDown, ChevronUp, List } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Message } from "../shared/types";
import { plain } from "./Inline";
import "./conversation.css";

export function Conversation({
  messages,
  children,
  spoken,
}: {
  messages: Message[];
  children: ReactNode;
  spoken?: string;
}) {
  const turns: (Message & { reply?: string })[] = [];
  for (const message of messages) {
    if (message.superseded || message.failure) continue;
    const previous = turns.at(-1);
    if (
      message.role === "teacher" &&
      previous?.role === "learner" &&
      previous.reply === undefined
    )
      previous.reply = message.text;
    else turns.push({ ...message });
  }
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [away, setAway] = useState(false);
  const [unread, setUnread] = useState(false);
  const following = useRef(true);
  const selected = useRef<string | null>(null);
  const last = messages.at(-1);
  const previousSpeech = useRef(spoken);
  const current = Math.max(0, Math.min(index, turns.length - 1));
  const article = (id: string) => document.getElementById("reply-" + id);
  const behavior = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth";
  function scrollToPosition(el: HTMLDivElement, destination: number) {
    const top = Math.max(
      0,
      Math.min(destination, el.scrollHeight - el.clientHeight),
    );
    // Animate the final screen even when a jump spans hundreds of messages.
    if (Math.abs(top - el.scrollTop) > el.clientHeight)
      el.scrollTop = top + Math.sign(el.scrollTop - top) * el.clientHeight;
    el.scrollTo({ top, behavior: behavior() });
  }
  function sync() {
    const el = viewport.current;
    if (!el?.clientHeight) return;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop < 14;
    setAway(!bottom);
    if (bottom) setUnread(false);
    const chosen = turns.findIndex((t) => t.id === selected.current);
    if (chosen >= 0) {
      setIndex(chosen);
      if (bottom && chosen === turns.length - 1) {
        selected.current = null;
        following.current = true;
      }
      return;
    }
    if (!el.querySelector("mark.spokenCue") || bottom)
      following.current = bottom;
    let i = turns.length - 1;
    if (!bottom)
      while (
        i > 0 &&
        (article(turns[i].id)?.offsetTop ?? 0) > el.scrollTop + 32
      )
        i--;
    setIndex(Math.max(i, 0));
  }
  function manual() {
    selected.current = null;
    following.current = false;
  }
  function jump(i: number) {
    const el = viewport.current;
    const t = turns[i];
    const node = t && article(t.id);
    if (!el || !node) return;
    setOpen(false);
    selected.current = t.id;
    following.current = false;
    setIndex(i);
    node.focus({ preventScroll: true });
    scrollToPosition(el, node.offsetTop - 14);
    sync();
    node.animate?.(
      [
        { backgroundColor: "#edcb7e77" },
        { backgroundColor: getComputedStyle(node).backgroundColor },
      ],
      { duration: behavior() === "instant" ? 0 : 850 },
    );
  }
  function latest() {
    const el = viewport.current!;
    selected.current = null;
    following.current = true;
    setOpen(false);
    el.focus({ preventScroll: true });
    scrollToPosition(el, el.scrollHeight);
  }
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!el.clientHeight) return;
    const gap = previousSpeech.current && !spoken;
    previousSpeech.current = spoken;
    if (gap) return;
    if (following.current) {
      const cue = el.querySelector("mark.spokenCue");
      if (cue) {
        const box = el.getBoundingClientRect(),
          line = cue.getBoundingClientRect();
        if (line.top < box.top || line.bottom > box.bottom)
          el.scrollTop += line.top - box.top - 12;
      } else el.scrollTop = el.scrollHeight;
    }
    sync();
  }, [last?.id, last?.text, messages.length, spoken]);
  useLayoutEffect(() => {
    if (!following.current && last?.role === "teacher") setUnread(true);
  }, [last?.id, last?.text]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const resize = new ResizeObserver(() => {
      if (!el.clientHeight) return;
      if (following.current && !el.querySelector("mark.spokenCue"))
        el.scrollTop = el.scrollHeight;
      sync();
    });
    resize.observe(el);
    if (el.firstElementChild) resize.observe(el.firstElementChild);
    return () => resize.disconnect();
  }, [turns.length]);
  useLayoutEffect(() => {
    if (!open) return;
    const item = list.current?.querySelector<HTMLElement>(
      '[aria-current="true"]',
    );
    item?.focus({ preventScroll: true });
    if (item && list.current)
      list.current.scrollTop =
        item.offsetTop - (list.current.clientHeight - item.offsetHeight) / 2;
    const dismiss = (e: PointerEvent) => {
      if (
        !list.current?.contains(e.target as Node) &&
        !trigger.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  return (
    <div className="thread">
      {turns.length > 1 && (
        <div className="turnNav" role="group" aria-label="Turn navigation">
          <button
            ref={trigger}
            aria-expanded={open}
            aria-label="Browse turns"
            onClick={() => setOpen(!open)}
          >
            <List size={16} />
            Turn {current + 1} of {turns.length}
            <ChevronDown size={13} />
          </button>
          <button
            disabled={!current}
            aria-label="Previous turn"
            title="Previous turn"
            onClick={() => jump(current - 1)}
          >
            <ChevronUp size={16} />
          </button>
          <button
            disabled={current >= turns.length - 1}
            aria-label="Next turn"
            title="Next turn"
            onClick={() => jump(current + 1)}
          >
            <ChevronDown size={16} />
          </button>
        </div>
      )}
      {open && (
        <div
          className="turnIndex"
          ref={list}
          role="group"
          aria-label="Conversation turns"
          onBlur={(e) => {
            if (
              e.relatedTarget &&
              !e.currentTarget.contains(e.relatedTarget) &&
              e.relatedTarget !== trigger.current
            )
              setOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
            }
            const row = e.target as HTMLElement;
            const next =
              e.key === "ArrowUp"
                ? row.previousElementSibling
                : e.key === "ArrowDown"
                  ? row.nextElementSibling
                  : null;
            if (next instanceof HTMLElement) {
              e.preventDefault();
              next.focus();
            }
          }}
        >
          {turns.map((m, i) => (
            <button
              key={m.id}
              aria-current={i === current ? "true" : undefined}
              onClick={() => jump(i)}
            >
              <span>{i + 1}</span>
              <span className="turnPreview">
                <b>{plain(m.text).replace(/\s+/g, " ").slice(0, 180)}</b>
                {m.reply && (
                  <small>
                    {plain(m.reply).replace(/\s+/g, " ").slice(0, 150)}
                  </small>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      <div
        className="conversation"
        aria-live="polite"
        aria-label="Conversation messages"
        role="log"
        ref={viewport}
        tabIndex={-1}
        onScroll={sync}
        onWheel={manual}
        onTouchMove={manual}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) manual();
        }}
        onKeyDown={(e) => {
          if (
            [
              "PageUp",
              "PageDown",
              "Home",
              "End",
              "ArrowUp",
              "ArrowDown",
            ].includes(e.key)
          )
            manual();
        }}
      >
        <div onClickCapture={e => { if ((e.target as Element).closest("summary")) manual(); }}>{children}</div>
      </div>
      {away && !open && (
        <button
          className="jumpLatest"
          title="Scroll to latest message"
          aria-label="Scroll to latest message"
          onClick={latest}
        >
          <ArrowDown size={17} />
          {unread && "New message"}
        </button>
      )}
    </div>
  );
}
