import type { lessonProgress } from "../shared/progress";
import "./lesson-progress.css";

export function LessonProgress({
  progress,
  busy,
  advance,
  recap,
}: {
  progress: NonNullable<ReturnType<typeof lessonProgress>>;
  busy: boolean;
  advance: () => void;
  recap: () => void;
}) {
  const { count, topics, focus, next, complete, covered, inProgress, checking } =
    progress;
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
      <details>
        <summary>
          <span aria-live="polite">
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
          {focus && <strong><span>Now</span> {focus}</strong>}
          {next && next !== focus && <span>Next · {next}</span>}
          {!focus && !next && <span>All topics {done.toLowerCase()}</span>}
        </span>
        <button disabled={busy} onClick={next ? advance : recap}>
          {next ? "Continue →" : "View recap"}
        </button>
      </div>
    </section>
  );
}
