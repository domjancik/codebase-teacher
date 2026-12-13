import { useEffect, useRef, useState } from "react";
import { Trophy } from "lucide-react";
import type { lessonProgress } from "../shared/progress";
import "./lesson-progress.css";

export function LessonProgress({
  progress, summary, recommendation, chooseTrack,
  busy,
  advance,
}: {
  progress: NonNullable<ReturnType<typeof lessonProgress>>;
  summary?: string;
  recommendation?: string;
  chooseTrack: () => void;
  busy: boolean;
  advance: () => void;
}) {
  const { count, topics, focus, next, complete, covered, inProgress, checking } =
    progress;
  const previouslyOpen = useRef(!!next);
  const [celebrating, celebrate] = useState(false);
  useEffect(() => {
    if (!next && previouslyOpen.current) celebrate(true);
    previouslyOpen.current = !!next;
    if (next) celebrate(false);
  }, [!!next]);
  useEffect(() => {
    if (!celebrating) return;
    const timer = window.setTimeout(() => celebrate(false), 2800);
    return () => window.clearTimeout(timer);
  }, [celebrating]);
  const done = checking ? "Understood" : "Covered";
  const state = (t: string) =>
    complete.has(t)
      ? done
      : inProgress.includes(t)
        ? next !== t && covered.has(t)
          ? "Covered"
          : "In progress"
        : next === t
          ? "Next"
          : "";
  return (
    <section className="lessonProgress" aria-label="Lesson progress">
      {celebrating && <span className="celebration" aria-hidden="true">
        {Array.from({length:24}, (_,i) => <i key={i} style={{
          left: (i * 37 % 100) + "%", animationDelay: (i % 7) * 70 + "ms",
          background: ["#df962a","#44a77a","#5792c7","#d67669"][i % 4],
        }}/>)}
      </span>}
      <details>
        <summary>
          <span aria-live="polite">
            {!next && <Trophy className="completionMedal" size={16} aria-hidden="true"/>}
            {next ? "Lesson progress" : "Lesson complete"} ·{" "}
            {checking && covered.size > count
              ? covered.size + " covered · "
              : ""}
            {count}/{topics.length} {checking ? "confirmed" : "covered"}
          </span>
          <span className="topicMeter" aria-hidden="true">
            {topics.map((t) => (
              <i
                key={t}
                data-focus={t === focus || undefined}
                className={
                  complete.has(t)
                    ? "covered"
                    : inProgress.includes(t)
                      ? "started"
                      : ""
                }
              />
            ))}
          </span>
        </summary>
        {!next && <p className="completionSummary">{summary}</p>}
        <ol>
          {topics.map((t, i) => (
            <li key={t} aria-current={t === focus ? "step" : undefined}>
              <span aria-hidden="true">{complete.has(t) ? "✓" : i + 1}</span>
              {t}
              <small>{t === focus ? "Now" : state(t)}</small>
            </li>
          ))}
        </ol>
      </details>
      <div>
        <span className="focusSummary" aria-live="polite">
          {!next && <strong>Recommended next</strong>}
          {!next && <span>{recommendation ?? "Choose another track"}</span>}
          {next && focus && <strong><span>Now</span> {focus}</strong>}
          {next && next !== focus && <span>Next · {next}</span>}

        </span>
        <button disabled={busy} onClick={next ? advance : chooseTrack}>
          {next ? "Continue →" : "Next track →"}
        </button>
      </div>
    </section>
  );
}
