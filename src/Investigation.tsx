import { RepositoryText } from "./RepositoryLinks";
import { lessonFields } from "./location";
import { useEffect, useState } from "react";
import type { Lesson, InvestigationReport } from "../shared/types";
import "./investigation.css";

function Sources({
  report,
  ids,
}: {
  report: InvestigationReport;
  ids: string[];
}) {
  return (
    <>
      {report.sources
        .filter((s) => ids.includes(s.id))
        .map((s) => (
          <details key={s.id}>
            <summary>
              {s.repository.split("/").at(-1)} · {s.path} · L{s.start}–{s.end}
            </summary>
            {s.url && (
              <a href={s.url} target="_blank" rel="noreferrer">
                Open source at {s.revision?.slice(0, 8)}
              </a>
            )}
            <pre>{s.text}</pre>
          </details>
        ))}
    </>
  );
}
export function InvestigationBoard({
  lesson,
  resume,
  initialReport,
}: {
  lesson: Lesson;
  resume: () => void;
  initialReport?: string;
}) {
  const { pins, reports } = lesson.investigation!;
  const [selection, select] = useState(() => ({
    count: reports.length,
    id: initialReport ?? new URLSearchParams(location.search).get("report"),
  }));
  const selected = selection.count === reports.length ? selection.id : null;
  const report = reports.find((r) => r.id === selected) ?? reports.at(-1);
  useEffect(() => {
    const board = document.querySelector(".boardScroll");
    if (board) board.scrollTop = 0;
    lessonFields(lesson.id, {
      report: report?.id,
      scene: undefined,
      step: undefined,
      pin: undefined,
    });
  }, [lesson.id, report?.id]);
  return (
    <section className="subject inquiry">
      <div className="actions">
        <strong>Investigate · Read-only</strong>
        <button onClick={resume}>Resume lesson</button>
      </div>
      <h1>{report?.title ?? "Check the implementation"}</h1>
      <div className="meta">
        {pins.map(({repo, head}) => {
          const label = repo.split("/").at(-1) + " · " + head.slice(0, 8);
          const github = /^github\.com\/[\w-]+\/[\w.-]+$/i.test(repo) && /^[a-f0-9]{40}$/i.test(head);
          return <code key={repo} title={head}>
            {github ? <a className="repoLink" href={`https://${repo}/tree/${head}`}
              target="_blank" rel="noopener noreferrer">{label}</a> : label}
          </code>;
        })}
      </div>
      {lesson.active && (
        <p role="status">
          {lesson.phase === "verifying" ? "Checking conclusions against the cited lines…" : lesson.phase === "composing"
            ? "Comparing the evidence…"
            : "Finding relevant files at pinned revisions…"}
        </p>
      )}
      {lesson.state === "error" && (
        <p>
          Verification failed. Retry in the conversation or resume the lesson.
        </p>
      )}
      {reports.length > 1 && (
        <select
          aria-label="Investigation report"
          value={report?.id}
          onChange={(e) =>
            select({ id: e.target.value, count: reports.length })
          }
        >
          {reports.map((r, i) => (
            <option key={r.id} value={r.id}>
              {i + 1}. {r.title}
            </option>
          ))}
        </select>
      )}
      {report && (
        <>
          {report.findings.length > 0 && <h2>Findings</h2>}
          {report.findings.map((f, i) => (
            <article key={i}>
              <strong>{f.review && f.review.status + " · "}{f.kind}</strong>
              {f.review && <details><summary>Original lesson claim</summary>
                <p>{f.review.claim}</p></details>}
              <p><RepositoryText text={f.text}/></p>
              <Sources report={report} ids={f.evidence} />
            </article>
          ))}
          {report.unknowns.length > 0 && (
            <article className="gaps">
              <h2>Still open</h2>
              {report.unknowns.map((u, i) => (
                <p key={i}><RepositoryText text={u}/></p>
              ))}
            </article>
          )}
          {report.proposals.length > 0 && <h2>Proposed improvements</h2>}
          {report.proposals.map((p, i) => (
            <article key={i}>
              <p><RepositoryText text={p.change}/></p>
              <p>
                <b>How to verify</b> · <RepositoryText text={p.check}/>
              </p>
              <Sources report={report} ids={p.evidence} />
            </article>
          ))}
        </>
      )}
    </section>
  );
}
