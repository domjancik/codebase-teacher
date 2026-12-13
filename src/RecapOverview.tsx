import { BookOpen, CircleCheck, FileText } from "lucide-react";
import Markdown from "react-markdown";
import { topicNotes } from "../shared/recap";
import { lessonProgress, learningSummary } from "../shared/progress";
import type { Lesson } from "../shared/types";
import { linkRepositories } from "./RepositoryLinks";
import "./recap.css";

export function RecapOverview({lesson}: {lesson: Lesson}) {
  const {card, target, evidence} = lesson;
  const progress = lessonProgress(lesson);
  const notes = topicNotes(lesson);
  const references = new Map(evidence.map(e => [e.id,e]));
  function sources(ids: string[]) {
    const refs = ids.flatMap(id => references.get(id) ?? []);
    if (!refs.length) return null;
    return <details className="recapSources">
      <summary>{refs.length} {refs.length === 1 ? "source" : "sources"}</summary>
      {refs.map(ref => {
        const label = ref.path + " · L" + ref.start + "–" + ref.end;
        return ref.url ? <a key={ref.id} href={ref.url} target="_blank" rel="noreferrer">
          <FileText size={13}/> {label}
        </a> : <span key={ref.id}>{label}</span>;
      })}
    </details>;
  }
  return <section className="recapOverview">
    <small><BookOpen size={15}/> {target.repo.split("/").at(-1)} · {target.head.slice(0,8)}</small>
    <h3>{target.track?.title ?? target.mode}</h3>
    {progress && !progress.next && <p>{learningSummary(lesson,progress.topics)}</p>}
    {(!notes.length || card.edited !== false) && card.recap && <article>
      <h4>{card.edited === false ? "Key takeaways" : "Your notes"}</h4>
      <p className="recapText">{card.recap}</p>
      {sources(card.sources)}
    </article>}
    {notes.map((note,i) => <article key={note.topic}>
      <h4><span>{String(i+1).padStart(2,"0")}</span> {note.topic}
        {progress?.complete.has(note.topic) && <CircleCheck size={16} aria-label={progress.checking ? "Confirmed" : "Covered"}/>}
      </h4>
      <Markdown rehypePlugins={[linkRepositories]} components={{img:({alt})=>alt || null}}>{note.text}</Markdown>
      {sources(note.sources)}
    </article>)}
    {!notes.length && !card.recap && <p>The teacher will add takeaways here as you work through the lesson.</p>}
  </section>;
}
