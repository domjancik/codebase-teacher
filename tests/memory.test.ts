import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";
import type { Attempt } from "../server/memory";
import type { Output } from "../server/runner";

const dir = mkdtempSync(path.join(tmpdir(), "teacher-memory-"));
process.env.TEACHER_DATA_DIR = dir;
process.env.TEACHER_CONFIG = path.join(dir, "empty.json");
const { learningContext, memory, memoryScope, recordAttempt, schedule } =
  await import("../server/memory");
const { newLesson, startTurn, events } = await import("../server/lesson");
const { evidence } = await import("../server/git");
const { load, save, forget } = await import("../server/store");
after(() => rmSync(dir, { recursive: true, force: true }));
const day = 86400000;
const example: Attempt = {
  id: "skill",
  topic: "Queueing",
  skill: "The handler enqueues before returning.",
  question: "When does the handler return?",
  result: "recalled",
  at: 0,
  source: "a",
  answer: "a",
  head: "head",
  path: "src/handler.ts",
  start: 1,
  end: 4,
  digest: "blob",
};

test("spacing advances on due recalls, preserves early due dates and resets after a miss", () => {
  const attempts = [example, { ...example, at: 100 }];
  assert.equal(schedule(attempts, day - 1)[0].due, day);
  assert.equal(schedule(attempts, day)[0].ready, true);
  attempts.push({ ...example, at: day });
  assert.equal(schedule(attempts)[0].due, 4 * day);
  attempts.push({ ...example, result: "missed", at: day * 2 });
  const missed = schedule(attempts, day * 2);
  assert.equal(missed[0].lastRecall, day);
  assert.equal(missed[0].due, day * 2 + 600000);
  attempts.push({ ...example, at: missed[0].due });
  assert.equal(schedule(attempts)[0].due, day * 3 + 600000);
  assert.equal(
    learningContext(schedule(attempts), false).skills[0].question,
    undefined,
  );
});

test("memory follows verified Git ranges and cannot give credit for an unsupported answer", async (t) => {
  const repo = fixture();
  t.after(() => rmSync(repo.dir, { recursive: true, force: true }));
  const target = { ...repo.input, baseRef: null };
  const file = path.join(repo.dir, "src/handler.ts");
  writeFileSync(
    file,
    "// comment\n".repeat(100) + "await queue.enqueue(job);\n",
  );
  repo.git("commit", "-qam", "Move handler");
  const lesson = await newLesson(target, "Explain", "codex", "Developer");
  const refs = await evidence(lesson.target, "enqueue");
  const source = refs.find((e) => e.path === "src/handler.ts")!;
  assert.ok(source.start > 1);
  const answer = "The handler awaits enqueue.";
  lesson.messages.push(
    { id: "a", role: "learner", text: answer, time: 1, evidence: [] },
    { id: "t", role: "teacher", text: "Feedback", time: 2, evidence: [] },
  );
  const out: Output = {
    title: "Queue",
    scene: "timeline",
    edges: [],
    scenarios: [],
    question: "",
    goal: "",
    invariants: [],
    owners: [],
    unknowns: [],
    learnerIntent: "answer or question",
    claims: [{ kind: "implemented", text: answer, evidence: [source.id] }],
    assessments: [],
    next: "open",
    demonstration: {
      topic: example.topic,
      skill: example.skill,
      question: example.question,
      learnerQuote: answer,
      sourceQuote: "await queue.enqueue(job)",
      evidenceId: source.id,
      previousId: null,
      result: "recalled",
    },
  };
  const attempt = recordAttempt(lesson, out, refs, [])!;
  assert.equal(attempt.at, 1);
  for (const change of [
    { sourceQuote: "wrong source" },
    { learnerQuote: "wrong answer" },
    { result: "missed" as const },
  ]) {
    assert.equal(
      recordAttempt(
        lesson,
        { ...out, demonstration: { ...out.demonstration!, ...change } },
        refs,
        [],
      ),
      undefined,
    );
  }
  assert.equal(
    recordAttempt(lesson, { ...out, learnerIntent: "direction" }, refs, []),
    undefined,
  );
  assert.equal(
    recordAttempt(lesson, { ...out, claims: [] }, refs, []),
    undefined,
  );
  lesson.evidence.push(...refs);
  save(lesson, { scope: memoryScope(lesson), attempt });
  assert.equal(
    memory({ ...lesson, target: { ...lesson.target, actor: "other" } }).length,
    0,
  );
  assert.equal(
    memory({
      ...lesson,
      target: {
        ...lesson.target,
        track: {
          trackId: "other",
          repositoryId: "demo",
          title: "Other",
          description: "",
          paths: [],
        },
      },
    }).length,
    0,
  );
  repo.git("commit", "--allow-empty", "-qm", "Unrelated change");
  const follow = await newLesson(target, "Teach-back", "codex", "Developer");
  assert.equal(follow.messages[0].text, example.question);
  const explain = await newLesson(target, "Explain", "codex", "Developer");
  assert.equal(explain.board.length, 0);
  const done = new Promise<void>((resolve) =>
    events.on(explain.id, (e) => {
      if (e.type === "completed") resolve();
    }),
  );
  startTurn(explain.id, "", "explain");
  await done;
  assert.equal(load(explain.id).messages[0].text, example.question);
  assert.equal(load(explain.id).messages[0].reviewId, attempt.id);
  const wrong = "The handler skips the queue.";
  const answered = load(explain.id);
  answered.messages.push(
    { id: "miss", role: "learner", text: wrong, time: day, evidence: [] },
    {
      id: "feedback",
      role: "teacher",
      text: "Feedback",
      time: day,
      evidence: [],
    },
  );
  const miss = recordAttempt(
    answered,
    {
      ...out,
      demonstration: {
        ...out.demonstration!,
        previousId: attempt.id,
        learnerQuote: wrong,
        result: "missed",
      },
    },
    answered.evidence,
    memory(answered),
  );
  assert.equal(miss?.result, "missed");
  assert.equal(miss?.id, attempt.id);
  writeFileSync(file, "return 202;\n");
  repo.git("commit", "-qam", "Remove enqueue");
  assert.equal(
    memory(await newLesson(target, "Explain", "codex", "Developer")).length,
    0,
  );
  forget(memoryScope(lesson), attempt.id);
  assert.equal(memory(follow).length, 0);
});
