import { glossaryTerms } from "./glossary";
import type { Concept } from "../shared/types";
import { memo, useEffect, useRef } from "react";
import Markdown from "react-markdown";
import { highlightSpeech } from "../shared/speech";

export const TeacherReply = memo(function TeacherReply({ messageId, text, cue, concepts, onSeek }: {
  messageId: string;
  text: string;
  cue?: number;
  concepts?: Concept[];
  onSeek?: (messageId: string, index: number) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const speaking = cue !== undefined;
  useEffect(() => {
    if (!speaking) return;
    const rail = body.current?.closest(".conversation");
    follow.current = true;
    const pause = () => { follow.current = false; };
    rail?.addEventListener("wheel", pause, { passive: true });
    rail?.addEventListener("touchmove", pause, { passive: true });
    return () => {
      rail?.removeEventListener("wheel", pause);
      rail?.removeEventListener("touchmove", pause);
    };
  }, [speaking]);
  useEffect(() => {
    const mark = body.current?.querySelector("mark.spokenCue");
    const rail = body.current?.closest(".conversation");
    if (!mark || !rail || !rail.clientHeight || !follow.current) return;
    const bounds = rail.getBoundingClientRect();
    const line = mark.getBoundingClientRect();
    if (line.top < bounds.top || line.bottom > bounds.bottom)
      rail.scrollTop += line.top - bounds.top - 12;
  }, [cue]);
  function seek(target: EventTarget) {
    if (!onSeek || !(target instanceof Element) || target.closest("a, [data-term]")) return;
    const index = target.closest<HTMLElement>("[data-sentence]")?.dataset.sentence;
    if (index !== undefined) onSeek(messageId, Number(index));
  }
  return (
    <div className="teacherReply" data-reply={messageId} ref={body}
      onClick={e => { if (window.getSelection()?.isCollapsed !== false) seek(e.target); }}
      onKeyDown={e => {
        if (!onSeek || !["Enter", " "].includes(e.key) || !(e.target instanceof Element) ||
            !e.target.matches('[data-sentence][role="button"]')) return;
        e.preventDefault();
        seek(e.target);
      }}>
      <Markdown rehypePlugins={[[highlightSpeech, cue, !!onSeek, concepts?.filter(c => c.messageId === messageId) ?? [], glossaryTerms]]}
        components={{ img: ({alt}) => alt || null }}>{text}</Markdown>
    </div>
  );
});
