import type { Lesson } from "../shared/types";

type Fields = Record<string, string | undefined>;

// One history entry per lesson or picker. Automatic scene changes and playback
// update that entry, so Back never steps through a narration sentence by sentence.
export function writeLocation(
  fields: Fields,
  action: "push" | "replace" | "patch" = "patch",
) {
  const url = new URL(location.href);
  if (action !== "patch") url.search = "";
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== location.href)
    history[action === "push" ? "pushState" : "replaceState"](null, "", url);
}

export function lessonFields(id: string, fields: Fields) {
  if (new URLSearchParams(location.search).get("lesson") === id)
    writeLocation(fields);
}

export function linkedLesson(params: URLSearchParams, previous: string | null) {
  if (!params.has("lesson"))
    return params.has("setup") || params.has("repo") ? null : previous;
  const id = params.get("lesson")!;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error("Invalid lesson link.");
  return id;
}

export function linkedView(lesson: Lesson, params: URLSearchParams) {
  const scene = lesson.board.find((s) => s.id === params.get("scene"));
  if (!scene) return lesson.view;
  const step =
    scene.steps.find((s) => s.id === params.get("step")) ?? scene.steps[0];
  if (!step) return lesson.view;
  return {
    scene: scene.id,
    step: step.id,
    pinned: params.get("pin") === "1" || scene !== lesson.board[0],
  };
}
