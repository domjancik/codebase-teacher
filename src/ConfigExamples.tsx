import { useEffect, useState } from "react";
import { FileCode2, ExternalLink } from "lucide-react";
import type { BoardScene, Lesson } from "../shared/types";
import { configScene, type ConfigExample } from "../shared/config-examples";
import { request } from "./api";
import "./config-examples.css";

export function useConfigExamples(lesson: Lesson, scene?: BoardScene) {
  const [result, setResult] = useState<{
    key: string;
    examples: ConfigExample[];
  }>();
  const key =
    scene && configScene(lesson, scene) && !scene.id.startsWith("draft-")
      ? lesson.id + "/" + scene.id
      : undefined;
  useEffect(() => {
    if (!key || !scene) return;
    let current = true;
    request<ConfigExample[]>("lessons/" + lesson.id + "/config-examples", {
      scene: scene.id,
    })
      .then((examples) => {
        if (current && Array.isArray(examples)) setResult({ key, examples });
      })
      .catch(() => {
        if (current) setResult(undefined);
      });
    return () => {
      current = false;
    };
  }, [key]);
  return key && result?.key === key ? result.examples : undefined;
}

export function ConfigExamples({
  examples,
  active,
  pointing,
}: {
  examples: ConfigExample[];
  active?: string;
  pointing: boolean;
}) {
  const selected = examples.find((e) => e.stepIds.includes(active ?? ""));
  return (
    <aside
      className="configExamples material"
      aria-label="Pinned configuration"
    >
      <header>
        <FileCode2 size={16} />
        <strong>Committed values</strong>
        <code>{examples[0].repository.split("/").at(-1)} · {examples[0].revision.slice(0, 8)}</code>
      </header>
      {examples.map((e, index) => {
        const end = e.start + e.lines.length - 1;
        return (
          <section
            key={index}
            className={pointing && e === selected ? "spotlight" : ""}
          >
            <a
              href={
                "https://" + e.repository + "/blob/" +
                e.revision +
                "/" +
                e.path +
                "#L" +
                e.start +
                "-L" +
                end
              }
              target="_blank"
              rel="noreferrer"
            >
              <b>{e.environment}</b>
              <span>
                {e.service} · {e.section === "image" ? "Image tag" : "HPA"}
              </span>
              <ExternalLink size={13} />
              <code>{e.path}</code>
            </a>
            <pre>
              {e.lines.map((line, i) => (
                <code
                  key={i}
                  data-key={i === e.highlight || undefined}
                  data-active={
                    (e === selected && i === e.highlight) || undefined
                  }
                  data-teacher-pointer={
                    pointing && e === selected && i === e.highlight
                      ? "line"
                      : undefined
                  }
                >
                  <span aria-hidden="true">{e.start + i}</span>
                  {line}
                </code>
              ))}
            </pre>
          </section>
        );
      })}
    </aside>
  );
}
