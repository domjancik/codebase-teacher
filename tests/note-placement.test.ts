import assert from "node:assert/strict";
import test from "node:test";
import { placeNote } from "../src/note-placement";

const board = { left: 0, top: 0, right: 800, bottom: 600 };
const flow = { ...board, top: 80, bottom: 300 };
const source = { ...board, left: 400, top: 300 };
const step = { ...flow, left: 600 };

test("teacher clears both the full flow and a second material", () => {
  assert.deepEqual(placeNote(board, step, [flow, source], 300, 130), {
    x: 90,
    y: 310,
  });
});

test("a crowded board leaves the teacher no placement over the diagram", () => {
  assert.equal(placeNote(board, step, [board], 54, 58), undefined);
  assert.equal(placeNote(board, step, [flow, source], 400, 130), undefined);
  assert.ok(placeNote(board, step, [flow, source], 54, 58));
});
