import assert from "node:assert/strict";
import test from "node:test";
import type { BoardScene, EvidenceRef, Message } from "../shared/types";
import { pointerLine, pointerTrack } from "../src/teacher-pointer";

const evidence: EvidenceRef = {
  id: "workflow", kind: "code", path: "deploy.yml", url: null, start: 1, end: 2,
  revision: "abc", digest: "", retrieved: "", scope: "", text: "build:\ndeploy:", freshness: "current",
};
const first = "The `build` job creates the image. It records the tag.";
const second = "The `deploy` job reads the tag.";
const scene: BoardScene = {
  id: "jobs", title: "Workflow", type: "graph", edges: [{ from: "build", to: "deploy" }],
  steps: [first, second].map((label, i) => ({
    id: i ? "deploy" : "build", label, evidence: [evidence.id], claimIds: [],
  })),
  evidence: [evidence.id], revision: "abc", freshness: "current", claimIds: [],
};
const feedback = "You identified the trigger.";
const message: Message = {
  id: "turn", role: "teacher", time: 0, text: [feedback, first, second, "What happens next?"].join("\n\n"),
  evidence: [evidence.id], assessments: [{ status: "supported", feedback, evidence: [evidence.id] }], sceneId: scene.id,
};

test("narrated claims, assessments and follow-ups use their own playback indices", () => {
  const track = pointerTrack(message, scene, [evidence], "abc");
  assert.deepEqual([...track.keys()], [0, 1, 2, 3]);
  assert.equal(track.get(0)?.stepId, undefined);
  assert.deepEqual(track.get(0)?.evidence, [evidence.id]);
  assert.deepEqual(track.get(1), { stepId: "build", evidence: [evidence.id], literals: ["build"] });
  assert.deepEqual(track.get(2)?.literals, []);
  assert.equal(track.get(2)?.stepId, "build");
  assert.equal(track.get(3)?.stepId, "deploy");
  assert.equal(track.has(4), false);
});

test("older replies require a unique sourced block in the visible scene", () => {
  assert.equal(pointerTrack({ ...message, sceneId: undefined }, scene, [evidence], "abc").get(3)?.stepId, "deploy");
  const repeated = { ...message, text: message.text + "\n\n" + second };
  assert.deepEqual([...pointerTrack(repeated, scene, [evidence], "abc").keys()], [0, 1, 2]);
  for (const changed of [{ sceneId: "elsewhere" }, { evidence: [] }, { superseded: true }]) {
    assert.equal(pointerTrack({ ...message, ...changed }, scene, [evidence], "abc").size, 0);
  }
  assert.equal(pointerTrack(message, scene, [evidence], "other").size, 0);
  assert.equal(pointerTrack(message, scene, [{ ...evidence, freshness: "stale" }], "abc").size, 0);
});

test("source focus narrows to one line only for unambiguous quoted identifiers", () => {
  assert.equal(pointerLine("buildImage();\nbuild();", ["build"]), 1);
  assert.equal(pointerLine("build();\nbuild();", ["build"]), undefined);
  assert.equal(pointerLine("build();\ndeploy();", ["build", "deploy"]), undefined);
  assert.equal(pointerLine("build();", []), undefined);
});

test("a narrated guide quotation belongs to its selected excerpt and sentence",()=>{
  const label='CI checks the commit. The guide says “Only commits **scoped to the service** count”.';
  const reply={...message,text:label,spotlights:[{text:label,id:evidence.id}],pointing:[{text:label,stop:0,evidence:[evidence.id]}]};
  const track=pointerTrack(reply,scene,[evidence],"abc");
  assert.equal(track.get(0)?.quotes,undefined);
  assert.deepEqual(track.get(1)?.quotes,["Only commits scoped to the service count"]);
});
