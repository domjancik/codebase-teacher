import { linkRepositories } from "./RepositoryLinks";
import { glossaryTerms } from "./glossary";
import type { Concept } from "../shared/types";
import { memo } from "react";
import Markdown from "react-markdown";
import { highlightSpeech } from "../shared/speech";

export const TeacherReply = memo(function TeacherReply({ messageId, text, cue, concepts, onSeek }: {
  messageId: string;
  text: string;
  cue?: number;
  concepts?: Concept[];
  onSeek?: (messageId: string, index: number) => void;
}) {
  function seek(target: EventTarget) {
    if (!onSeek || !(target instanceof Element) || target.closest("a, [data-term]")) return;
    const index = target.closest<HTMLElement>("[data-sentence]")?.dataset.sentence;
    if (index !== undefined) onSeek(messageId, Number(index));
  }
  return (
    <div className="teacherReply" data-reply={messageId}
      onClick={e => { if (window.getSelection()?.isCollapsed !== false) seek(e.target); }}
      onKeyDown={e => {
        if (!onSeek || !["Enter", " "].includes(e.key) || !(e.target instanceof Element) ||
            !e.target.matches('[data-sentence][role="button"]')) return;
        e.preventDefault();
        seek(e.target);
      }}>
      <Markdown rehypePlugins={[linkRepositories, [highlightSpeech, cue, !!onSeek, concepts?.filter(c => c.messageId === messageId) ?? [], glossaryTerms]]}
        components={{ img: ({alt}) => alt || null }}>{text}</Markdown>
    </div>
  );
});
