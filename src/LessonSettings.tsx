import { useEffect, useId, useRef } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import type { Lesson, Provider } from "../shared/types";

const paces = {
  slower: "Slower",
  comfortable: "Balanced",
  faster: "Faster",
} as const;
export function LessonSettings({
  lesson,
  provider,
  onProvider,
  onPace,
}: {
  lesson: Lesson;
  provider: Provider;
  onProvider: (p: Provider) => void;
  onPace: (change: Pick<Lesson, "pace" | "checks">) => void;
}) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pace = lesson.pace ?? "comfortable";
  const investigation = !!lesson.investigation;
  useEffect(() => {
    const el = menu.current!,
      trigger = anchor.current!;
    function position() {
      if (!el.matches(":popover-open")) return;
      const box = trigger.getBoundingClientRect();
      el.style.left =
        Math.max(
          10,
          Math.min(
            innerWidth - el.offsetWidth - 10,
            box.right - el.offsetWidth + 12,
          ),
        ) + "px";
      el.style.top =
        Math.min(
          innerHeight - el.offsetHeight - 10,
          Math.max(10, box.top - el.offsetHeight - 12),
        ) + "px";
    }
    const observer = new ResizeObserver(position);
    observer.observe(el);
    observer.observe(trigger.closest(".rail")!);
    el.addEventListener("toggle", position);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      el.removeEventListener("toggle", position);
      observer.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, []);
  return (
    <>
      <button
        ref={anchor}
        popoverTarget={id}
        className="preferencesButton"
        aria-label="Lesson settings"
        aria-description={
          investigation ? "Runner" : "Lesson pace · " + paces[pace]
        }
        title="Lesson settings"
      >
        <SlidersHorizontal size={16} />
        <span>
          {investigation ? (
            "Settings"
          ) : (
            <>
              <span className="pacePrefix">Pace · </span>
              {paces[pace]}
            </>
          )}
        </span>
      </button>
      <div
        id={id}
        ref={menu}
        popover="auto"
        role="group"
        aria-label="Lesson preferences"
        className="preferences"
      >
        <div className="settingsHeading">
          <strong>Lesson settings</strong>
          <button
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-label="Close settings"
          >
            <X size={16} />
          </button>
        </div>
        {!investigation && (
          <>
            <fieldset>
              <legend>Lesson pace</legend>
              <div className="paceChoice">
                {(Object.keys(paces) as (keyof typeof paces)[]).map((key) => (
                  <label key={key}>
                    <input
                      type="radio"
                      name={id}
                      checked={pace === key}
                      onChange={() => onPace({ pace: key })}
                    />
                    {paces[key]}
                  </label>
                ))}
              </div>
            </fieldset>
            {lesson.target.mode === "Explain" && (
              <label className="quickChecks">
                <span>
                  Quick checks<small>Ask a question between ideas</small>
                </span>
                <input
                  type="checkbox"
                  aria-label="Quick checks"
                  checked={lesson.checks !== false}
                  onChange={(e) => onPace({ checks: e.target.checked })}
                />
              </label>
            )}
          </>
        )}
        <label className="runnerChoice">
          Runner
          <select
            aria-label="Runner"
            value={provider}
            onChange={(e) => onProvider(e.target.value as Provider)}
          >
            <option value="codex">Codex CLI</option>
            <option value="claude">Claude Code</option>
          </select>
        </label>
        {lesson.active && (
          <small>Switching runners stops the current turn.</small>
        )}
      </div>
    </>
  );
}
