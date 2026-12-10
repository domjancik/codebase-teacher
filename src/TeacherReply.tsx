import { memo, useEffect, useRef } from "react";
import Markdown from "react-markdown";
import { highlightSpeech } from "../shared/speech";

export const TeacherReply = memo(function TeacherReply({ text, cue }: { text: string; cue?: number }) {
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
  return (
    <div className="teacherReply" ref={body}>
      <Markdown rehypePlugins={cue === undefined ? [] : [[highlightSpeech, cue]]}
        components={{ img: ({alt}) => alt || null }}>{text}</Markdown>
    </div>
  );
});
