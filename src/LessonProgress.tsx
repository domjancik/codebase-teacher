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
  const { count, topics, next, covered } = progress;
  return (
    <section className="lessonProgress" aria-label="Lesson progress">
      <details>
        <summary>
          <span aria-live="polite">
            {next ? "Lesson progress" : "Lesson complete"} · {count}/
            {topics.length}
          </span>
          <span className="topicMeter" aria-hidden="true">
            {topics.map((t) => (
              <i key={t} className={covered.has(t) ? "covered" : ""} />
            ))}
          </span>
        </summary>
        <ol>
          {topics.map((t, i) => (
            <li key={t} aria-current={t === next ? "step" : undefined}>
              <span aria-hidden="true">{covered.has(t) ? "✓" : i + 1}</span>
              {t}
              <small>
                {covered.has(t) ? "Covered" : next === t ? "Next" : ""}
              </small>
            </li>
          ))}
        </ol>
      </details>
      <div>
        <span>{next ? "Next · " + next : "All topics covered"}</span>
        <button disabled={busy} onClick={next ? advance : recap}>
          {next ? "Continue →" : "View recap"}
        </button>
      </div>
    </section>
  );
}
