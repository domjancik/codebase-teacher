import { memo } from "react";
import { captionSpeech } from "../shared/speech";
import Markdown from "react-markdown";

// Board labels are single lines written by the teacher, so they carry the
// same inline Markdown as its replies: bold lead-ins, inline code, emphasis.
// The board numbers its own steps, so a leading "1." or "-" is dropped.
const unlist = (text: string) =>
  text.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, "").trim();

/** Label text without Markdown markers, for titles and accessible names. */
export const plain = (text: string) =>
  unlist(text)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|[`*])/g, "");

const marks = ["strong", "em", "code", "del"];

/** Inline Markdown only: block wrappers are unwrapped so it can sit in a button. */
export const Inline = memo(function Inline({ text }: { text: string }) {
  return (
    <Markdown allowedElements={marks} unwrapDisallowed>
      {unlist(text)}
    </Markdown>
  );
});

/** A step label. A bold opening phrase becomes the step's title line. */
export const StepText = memo(function StepText({ text }: { text: string }) {
  const lead = unlist(text).match(/^\*\*([^*]+)\*\*[\s:–—-]*([\s\S]*)$/);
  return (
    <span className="stepText">
      {lead ? (
        <>
          <strong className="lead">
            <Inline text={lead[1]} />
          </strong>
          {lead[2] && <Inline text={lead[2]} />}
        </>
      ) : (
        <Inline text={text} />
      )}
    </span>
  );
});

// Captions are read-only. Leave navigation and sentence seeking in the chat.
export const SpeechCaption = memo(function SpeechCaption({ text, index }: {
  text: string;
  index: number;
}) {
  return (
    <Markdown allowedElements={marks} unwrapDisallowed rehypePlugins={[[captionSpeech, index]]}>
      {text}
    </Markdown>
  );
});
