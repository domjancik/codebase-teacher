import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Output, TeachingRunner } from "../server/runner";
import type { Action } from "../server/lesson";
import type { LessonCard } from "../shared/types";
import { fixture } from "./fixture";

const scratch = mkdtempSync(path.join(tmpdir(), "lesson-state-"));
process.env.TEACHER_DATA_DIR = scratch;
process.env.TEACHER_CONFIG = path.join(scratch, "defaults.json");
const { newLesson, events, startTurn, publicState, exportCard } = await import("../server/lesson");
const { editRecap, updateRecap } = await import("../server/recap");
const { load, save } = await import("../server/store");
const { config } = await import("../server/config");
config.runner.codexBin = path.join(scratch, "offline");
const repo = fixture();
after(() => {
  rmSync(scratch, { recursive: true, force: true });
  rmSync(repo.dir, { recursive: true, force: true });
});

const initial = await newLesson(repo.input, "Teach-back", "codex", "Developer");
const source = (file: string) => initial.evidence.find(e => e.path === file && e.kind === "code")!.id;
const handler = {text: "The handler awaits enqueue.", kind: "implemented" as const, evidence: [source("src/handler.ts")]};
const worker = {text: "The worker awaits the write.", kind: "implemented" as const, evidence: [source("src/worker.ts")]};
const reference: Output = {
  title: "Job dispatch", goal: "Trace a job", claims: [handler, worker], assessments: [],
  question: "", scene: "timeline", next: "listening", edges: [], scenarios: [],
  owners: ["worker"], invariants: [], unknowns: [],
};
const failure: TeachingRunner = {async *run() { yield {type: "failed", reason: "Unavailable"}; }};
const respond = (value: Output): TeachingRunner => ({
  async *run() { yield {type: "completed", value}; },
});

async function turn(id: string, action: Action, runner: TeachingRunner, text = "", revises?: string) {
  const event = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      events.off(id, finish);
      reject(Error("Turn timed out"));
    }, 10000);
    function finish({type}: {type: string}) {
      if (type !== "completed" && type !== "failed") return;
      clearTimeout(timer);
      events.off(id, finish);
      resolve(type);
    }
    events.on(id, finish);
    startTurn(id, text, action, runner, revises);
  });
  const lesson = load(id);
  assert.equal(event, runner === failure ? "failed" : "completed", lesson.messages.at(-1)?.text);
  return lesson;
}

test("failed preparation retries privately, and hints and skips preserve the model", async () => {
  const lesson = await newLesson(repo.input, "Teach-back", "codex", "Developer");
  const failed = await turn(lesson.id, "prepare", failure);
  assert.equal(failed.pendingTurn?.action, "prepare");
  assert.ok(!("pendingTurn" in publicState(failed)));
  const prepared = await turn(lesson.id, "retry", {
    async *run({prompt}) {
      assert.equal(JSON.parse(prompt).task, "Build the private reference model.");
      yield {type: "completed", value: reference};
    },
  });
  assert.equal(prepared.pendingTurn, undefined);
  assert.equal(prepared.state, "listening");
  assert.deepEqual(prepared.messages, lesson.messages);
  assert.deepEqual(prepared.model?.steps, [handler, worker]);
  assert.equal(publicState(prepared).evidence.length, 0);
  for (const action of ["hint", "skip"] as const) {
    await turn(lesson.id, action, failure);
    const retried = await turn(lesson.id, "retry", {
      async *run({prompt}) {
        const payload = JSON.parse(prompt);
        assert.equal(payload.task, action);
        assert.deepEqual(payload.priorModel, prepared.model);
        assert.ok(!payload.history.some((m: {text:string}) => m.text === "Unavailable"));
        yield {type: "completed", value: {...reference, claims: [], question: "Which step starts the work?"}};
      },
    });
    assert.deepEqual(retried.model, prepared.model);
    assert.equal(retried.board.length, 0);
    assert.equal(retried.card.recap, "");
  }
});

test("teach-back preserves its reference and withdraws superseded credit", async () => {
  const prepared = await turn(initial.id, "prepare", respond(reference));
  const answer = await turn(initial.id, "answer", respond({
    ...reference, claims: [worker], assessments: [
      {status: "supported", feedback: "You explained the enqueue.", evidence: handler.evidence, quote: ""},
    ],
  }), "It queues the job.");
  assert.deepEqual(answer.model, prepared.model);
  const confirm = (expected: string[]): TeachingRunner => ({
    async *run({prompt}) {
      assert.deepEqual(JSON.parse(prompt).learnerProgress, expected);
      yield {type: "completed", value: {...reference, claims: [], question: "What happens next?"}};
    },
  });
  await turn(initial.id, "hint", confirm(["You explained the enqueue."]));
  const learner = answer.messages.find(m => m.role === "learner")!;
  await turn(initial.id, "answer", confirm([]), "I am uncertain.", learner.id);
});

test("an edited recap survives a new reply, revision, acceptance and restore", async () => {
  const lesson = await newLesson(repo.input, "Explain", "codex", "Developer");
  const text = "Explain the caller.";
  await turn(lesson.id, "answer", failure, text);
  const answered = await turn(lesson.id, "retry", {
    async *run({prompt}) {
      assert.equal(JSON.parse(prompt).latestLearnerMessage, text);
      yield {type: "completed", value: {...reference, claims: [handler]}};
    },
  });
  assert.equal(answered.messages.filter(m => m.text === text).length, 1);
  const first = {version: answered.card.version, recap: "My caller notes", decisions: ["Check ownership"]};
  editRecap(answered.card, first);
  const savedVersion = answered.card.version;
  save(answered);
  const learner = answered.messages.find(m => m.role === "learner")!;
  const revised = await turn(lesson.id, "answer", respond({...reference, claims: [worker], unknowns: ["Deployment?"]}),
    "Explain the worker.", learner.id);
  assert.equal(revised.card.recap, first.recap);
  assert.deepEqual(revised.card.decisions, first.decisions);
  assert.deepEqual(revised.card.sources, handler.evidence);
  assert.deepEqual(revised.card.suggestion, {recap: worker.text, sources: worker.evidence, decisions:["Deployment?"]});
  assert.equal((await exportCard(revised)).sources.length, 1);
  assert.throws(() => editRecap(revised.card, {...first, version: savedVersion}), /changed/);
  editRecap(revised.card, {version: revised.card.version, recap: first.recap + "\n" + worker.text,
    decisions: [...first.decisions, "Deployment?"], acceptSuggestion: true});
  save(revised);
  const restored = load(lesson.id);
  assert.equal(restored.card.suggestion, undefined);
  assert.equal(restored.card.history?.length, 2);
  assert.equal((await exportCard(restored)).sources.length, 2);
  editRecap(restored.card, {version: restored.card.version, recap: first.recap, restoreVersion: savedVersion});
  assert.deepEqual(restored.card.sources, handler.evidence);
  assert.deepEqual(restored.card.decisions, first.decisions);
  assert.equal(restored.card.history?.length, 3);
});

test("legacy notes, decision-only changes, dismissal and check-only changes are versioned", () => {
  const card: LessonCard = { version: 5, recap: "Legacy edit", sources: handler.evidence,
    decisions: ["Kept"], checks: [], shareStatus: "private" };
  updateRecap(card, [], ["New question"], "");
  assert.deepEqual(card.decisions, ["Kept"]);
  assert.deepEqual(card.suggestion?.decisions, ["New question"]);
  assert.equal(card.version, 6);
  editRecap(card, {version: 6, recap: card.recap, dismissSuggestion: true});
  assert.equal(card.suggestion, undefined);
  updateRecap(card, [], [], "Where does the job start?");
  assert.equal(card.version, 8);
  updateRecap(card, [], [], "Where does the job start?");
  assert.equal(card.version, 8);
  assert.equal(card.recap, "Legacy edit");
});

test("whole-lesson notes rebuild older topics, preserve sources and respect edits", async () => {
  const lesson = structuredClone(initial);
  lesson.target.mode = "Explain";
  lesson.target.mergeBase = null;
  lesson.target.track = {trackId:"application-shell",topics:["Dashboard boot","Routing","Layout"],repositoryId:"dashboard",title:"App",description:"",paths:[]};
  const base = {role:"teacher" as const, time:1, evidence:handler.evidence};
  lesson.messages = [
    {...base,id:"1",text:"First explanation.",startedTopics:["Dashboard boot"]},
    {...base,id:"2",text:"Correct! The handler awaits enqueue.\n\nWhat happens next?",understoodTopic:"Dashboard boot"},
    {...base,id:"3",text:"A superseded answer.",coveredTopics:["Dashboard boot"],superseded:true},
    {...base,id:"4",text:"A different example.",evidence:worker.evidence,
      coveredTopics:["Routing"],topicNotes:[{topic:"Routing",text:worker.text,sources:worker.evidence}]},
  ];
  lesson.card.recap = worker.text;
  const card = publicState(lesson).card;
  assert.match(card.recap,/Dashboard boot\nFirst explanation\.\n\nThe handler awaits enqueue\./);
  assert.match(card.recap,/Routing\nThe worker awaits the write/);
  assert.doesNotMatch(card.recap,/superseded|Correct|What happens/);
  assert.deepEqual(card.sources,[...handler.evidence,...worker.evidence]);
  const exported = await exportCard(lesson);
  assert.equal(exported.recap,card.recap);
  assert.equal(exported.sources.length,2);
  assert.equal(lesson.card.recap,worker.text);
  lesson.card.edited = true;
  assert.equal(publicState(lesson).card.recap,worker.text);
});

test("untracked generated notes retain distinct claims and source anchors", () => {
  const card = structuredClone(initial.card);
  for (const claim of [handler,worker,handler]) updateRecap(card,[claim],[],"");
  assert.equal(card.recap, handler.text+"\n"+worker.text);
  assert.deepEqual(card.sources,[...handler.evidence,...worker.evidence]);
});
