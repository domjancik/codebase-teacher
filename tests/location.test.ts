import test from "node:test";
import assert from "node:assert/strict";
import type { Lesson } from "../shared/types";
import { linkedLesson, linkedView } from "../src/location";

test("explicit navigation takes precedence over the last lesson", () => {
  const read = (search: string) =>
    linkedLesson(new URLSearchParams(search), "last");
  assert.equal(read(""), "last");
  assert.equal(read("lesson=linked"), "linked");
  assert.equal(read("setup=1"), null);
  assert.equal(read("repo=demo-mono"), null);
  for (const invalid of [
    "lesson=",
    "lesson=..",
    "lesson=foo%2Fbar",
    "lesson=a%3Fb",
  ])
    assert.throws(() => read(invalid), /Invalid lesson link/);
});

test("linked views use existing scene and step IDs with safe fallbacks", () => {
  const lesson = {
    board: [
      { id: "now", steps: [{ id: "one" }, { id: "two" }] },
      { id: "past", steps: [{ id: "first" }] },
    ],
    view: { scene: "past", step: "first", pinned: true },
  } as unknown as Lesson;
  const view = (query: string) =>
    linkedView(lesson, new URLSearchParams(query));
  assert.deepEqual(view("scene=now&step=two"), {
    scene: "now",
    step: "two",
    pinned: false,
  });
  assert.deepEqual(view("scene=now&step=missing&pin=1"), {
    scene: "now",
    step: "one",
    pinned: true,
  });
  assert.deepEqual(view("scene=past&step=first"), lesson.view);
  assert.deepEqual(view("scene=unknown"), lesson.view);
});
