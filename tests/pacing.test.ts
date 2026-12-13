import "./use-example";
import test from "node:test";
import assert from "node:assert/strict";
import { guidedIntro, pacedReply, pacing } from "../server/pacing";
import type { EvidenceRef, Lesson } from "../shared/types";
import { boardScene } from "../shared/board-schema";

const lesson = {
  target: {
    track: { repositoryId:"demo-mono", trackId: "architecture-fundamentals", source: "pinned-guides" },
  },
  messages: [],
  board: [],
} as unknown as Lesson;
const sources = [
  {
    id: "ownership",
    kind: "guide",
    path: "docs/guides/architecture-guidelines.md",
    text: "`modules/` own business behavior",
  },
  {
    id: "events",
    kind: "guide",
    path: "docs/guides/communication-patterns.md",
    text: "an order event is published to RabbitMQ. `demo-cd` infrastructure consumes it via Argo Events. Argo then sends an HTTP request to the ingestion service. onOrderCreated",
  },
] as EvidenceRef[];
test("guided opening requires both pinned passages and expands on Continue", () => {
  assert.equal(guidedIntro(lesson, sources.slice(1), ""), undefined);
  const first = guidedIntro(lesson, sources, "")!;
  assert.equal(first.claims.length, 1);
  assert.equal(first.flow?.length, 2);
  assert.equal(pacedReply(first, 2, true).question, first.question);
  assert.equal(pacedReply(first, 2, false).question, "");
  assert.equal(
    pacedReply({ ...first, question: "Why? How?" }, 2, true).question,
    "",
  );
  const next = {
    ...lesson,
    board: [{ title: first.title, id: "b" }],
    messages: [{ role: "teacher", sceneId: "b" }],
  } as Lesson;
  assert.equal(guidedIntro(next, sources, "I think it waits"), undefined);
  const slower = guidedIntro(
    { ...next, pace: "slower" },
    sources,
    "Continue",
  )!;
  assert.equal(slower.flow?.length, 3);
  assert.equal(slower.claims.length, 1);
  const second = guidedIntro(next, sources, "Continue")!;
  assert.deepEqual(
    second.flow?.map((s) => s.via),
    ["start", "event", "event", "HTTP"],
  );
  const scene = {
    type: "timeline",
    title: "Flow",
    id: "b",
    revision: "a".repeat(40),
    freshness: "current",
    evidence: ["events"],
    claimIds: [],
    steps: second.claims.map((c, i) => ({
      label: c.text,
      id: String(i),
      evidence: c.evidence,
      claimIds: [],
    })),
    flow: second.flow,
  };
  assert.ok(boardScene.safeParse(scene).success);
  assert.ok(
    !boardScene.safeParse({ ...scene, steps: scene.steps.slice(0, 1) }).success,
  );
  assert.ok(
    !boardScene.safeParse({ ...scene, flow: scene.flow!.slice(1) }).success,
  );
});
test("pace controls the next step and explicit requests can go deeper", () => {
  assert.equal(pacing(lesson, "").count, 2);
  assert.equal(pacing({ ...lesson, pace: "slower" }, "Continue").count, 1);
  assert.equal(pacing({ ...lesson, pace: "faster" }, "Continue").count, 4);
  assert.equal(
    pacing({ ...lesson, pace: "slower" }, "Show every step").count,
    Infinity,
  );
});
