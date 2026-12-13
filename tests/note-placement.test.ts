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

test("home puts the robot near the board center in the closest clear space", () => {
  const face = { x: 116, y: 129 };
  assert.deepEqual(placeNote(board, board, [flow], 390, 278, face), {
    x: 284, y: 310,
  });
});

test("a wider caption keeps the robot aligned beside the diagram", () => {
  const diagram = { ...board, right: 350 };
  const target = { left: 210, right: 300, top: 200, bottom: 240 };
  for (const width of [220, 420]) {
    assert.deepEqual(placeNote(board, target, [diagram], width, 150, { x: 60, y: 65 }, 5), {
      x: 355, y: 155,
    });
  }
});
