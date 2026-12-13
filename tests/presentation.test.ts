import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutFor, routeFor, materialsFor } from "../shared/presentation";
import { teachingMaterials } from "../server/materials";
import { walkthroughPrompt } from "../server/walkthrough";
import { pointerTrack } from "../src/teacher-pointer";
import { linkedView } from "../src/location";
import type { Output } from "../server/runner";
import type { Lesson, BoardScene, EvidenceRef } from "../shared/types";

const steps = ["Build", "Dev", "Approval", "Production", "Stop"].map((id) => ({
  id,
  node: id,
  label: id + " explanation.",
  evidence: ["guide", "test"],
  claimIds: [id],
}));
const graph: BoardScene = {
  type: "graph",
  title: "Deploy to production",
  id: "release",
  steps,
  scenarios: [
    { name: "Tagged", steps: ["Build", "Dev", "Approval", "Production"] },
    { name: "No tag", steps: ["Build", "Dev", "Stop"] },
  ],
  edges: [
    { from: "Build", to: "Dev" },
    { from: "Dev", to: "Approval" },
    { from: "Dev", to: "Stop" },
  ],
  revision: "abc",
  freshness: "current",
  evidence: ["guide", "test"],
  claimIds: steps.map((s) => s.id),
};
const evidence = ["guide", "test"].map(
  (id) =>
    ({
      id,
      revision: "abc",
      path: id === "guide" ? "guide.md" : "worker.test.ts",
      kind: id,
      freshness: "current",
    }) as EvidenceRef,
);
test("selected scenario preserves original pointer indices and excludes other branches", () => {
  assert.equal(layoutFor(graph), "pipeline");
  assert.equal(routeFor(graph).steps.length, 4);
  assert.equal(routeFor(graph, -1).steps.length, 5);
  const prompt = walkthroughPrompt(graph, 1);
  assert.deepEqual(
    prompt.stops.map((s) => s?.stop),
    [0, 1, 4],
  );
  assert.deepEqual(
    prompt.edges.map((e) => e.to),
    ["Dev", "Stop"],
  );
  assert.equal(layoutFor({ ...graph, layout: "decision" }), "decision");
});
test("only cited materials from this lesson can attract the pointer", () => {
  const draft = {
    claims: [
      { text: steps[0].label, evidence: ["test"], showSource: "test" },
      { text: steps[1].label, evidence: ["test"], showSource: "guide" },
    ],
  } as Output;
  const plan = teachingMaterials(draft, evidence, graph);
  assert.deepEqual(plan.materials, ["source:test"]);
  assert.equal(plan.spotlights?.length, 1);
  const track = pointerTrack(
    {
      ...plan,
      id: "x",
      role: "teacher",
      text: steps[0].label,
      sceneId: graph.id,
      time: 0,
      evidence: ["test"],
    },
    graph,
    evidence,
    "abc",
  );
  assert.equal(track.get(0)?.source, "test");
  assert.deepEqual(teachingMaterials(draft, [], graph), {});
});
test("materials and exact scenario restore from links within the same lesson", () => {
  const lesson = { board: [graph], evidence } as Lesson;
  const ids = [
    "scene:release",
    "source:guide",
    "source:guide",
    "source:foreign",
    "source:test",
  ];
  const params = new URLSearchParams({
    scene: "release",
    step: "Stop",
    scenario: "1",
    materials: ids.join(","),
  });
  assert.deepEqual(materialsFor(lesson, ids), [
    "scene:release",
    "source:guide",
    "source:test",
  ]);
  const view = linkedView(lesson, params);
  assert.deepEqual(view?.materials, materialsFor(lesson, ids));
  assert.equal(view?.scenario, 1);
  params.set("scenario", "0");
  assert.equal(linkedView(lesson, params)?.scenario, undefined);
});
