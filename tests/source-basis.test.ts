import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";
import { evidenceBasis } from "../shared/evidence";
import type { Output } from "../server/runner";

const temp = mkdtempSync(path.join(tmpdir(), "teacher-source-basis-"));
process.env.TEACHER_DATA_DIR = temp;
process.env.TEACHER_CONFIG = path.join(temp, "config.json");
const { evidence, pin } = await import("../server/git");
const { authorize, newLesson, validate } = await import("../server/lesson");
const { save } = await import("../server/store");
const { config } = await import("../server/config");
const { verifySources } = await import("../server/context");
const repo = fixture();
after(() => {
  for (const dir of [repo.dir, temp]) rmSync(dir, {recursive:true, force:true});
});
writeFileSync(path.join(repo.dir, "README.md"), "Always use the queue.\n");
writeFileSync(path.join(repo.dir, "src/latest.ts"), "export const label = '✨ Bonjour';\n");
writeFileSync(path.join(repo.dir, "src/binary.ts"), Buffer.from([0, 1, 2, 255]));
writeFileSync(path.join(repo.dir, "src/large.ts"), "a".repeat(250001));
repo.git("add", ".");
repo.git("commit", "-qm", "Documentation and batch fixtures");
const lesson = await newLesson(repo.input, "Teach-back", "codex", "Developer");

test("documentation, tests, and implementation remain distinct on diffs and legacy lessons", () => {
  const doc = lesson.evidence.find(e => e.kind === "guide")!;
  const implementation = lesson.evidence.find(e => e.path === "src/handler.ts" && e.kind === "code")!;
  const draft: Output = {
    title: "Queue", scene: "timeline", assessments: [], question: "", claims: [],
    edges: [], scenarios: [], owners: [], goal: "Queue", invariants: [], unknowns: [], next: "open",
  };
  for (const source of lesson.evidence.filter(e => /README|handler\.test/.test(e.path))) {
    const documented = source.path === "README.md";
    assert.equal(evidenceBasis(source), documented ? "documented" : "tested");
    const claim = {text: "Check queue delivery", evidence: [source.id], kind: "implemented" as const};
    const legacy = structuredClone(lesson);
    legacy.evidence.find(e => e.id === source.id)!.kind = "code";
    for (const state of [lesson, legacy]) {
      assert.throws(() => validate(state, {...draft, claims:[claim]}, "answer"), /pinned Git/);
      validate(state, {...draft, claims:[{...claim, kind: documented ? "intended" : "tested"}]}, "answer");
      for (const status of ["supported", "incomplete"] as const) {
        assert.throws(() => validate(state, {...draft, assessments:[{
          status, feedback:"Check the queue.", quote:"", evidence:[source.id],
        }]}, "answer"), /implementation evidence/);
      }
      const conflicting = {status: "conflicting" as const, feedback: "Review this.", quote: source.text,
        evidence: [source.id, implementation.id]};
      assert.throws(() => validate(state, {...draft, assessments:[conflicting]}, "answer"), /matching quotation/);
    }
  }
  const guide = structuredClone(lesson);
  guide.target.track = {source: "pinned-guides", repositoryId: "example", trackId: "first",
    title: "Guides", description: "Read the queue guide", paths: [doc.path]};
  validate(guide, {...draft, assessments:[{status:"conflicting", feedback:"The guide says otherwise.",
    quote:doc.text, evidence:[doc.id]}]}, "answer");
});

test("batch reads isolate tracks and commits and skip binary and oversized files", async () => {
  const target = lesson.target;
  assert.ok(lesson.evidence.some(e => e.path === "src/latest.ts" && evidenceBasis(e) === "implemented" && e.text.includes("✨")));
  assert.ok(lesson.evidence.some(e => e.kind === "code" && e.path === "src/worker.ts"));
  assert.ok(!lesson.evidence.some(e => /large|binary/.test(e.path)));
  const first = await evidence({...target, track: {repositoryId: "example", trackId: "first", title: "Test",
    description: "One path", paths: ["src/worker.ts"]}});
  assert.ok(first.length && first.every(e => e.path === "src/worker.ts"));
  const prior = await pin({...repo.input, headRef: repo.head}, "Teach-back", "Developer");
  assert.ok(!(await evidence(prior)).some(e => e.path === "src/latest.ts"));
  const warm = await evidence(target);
  assert.deepEqual(warm.map(e => e.id), lesson.evidence.map(e => e.id));
  await assert.rejects(evidence(target, "", AbortSignal.abort()), {name:"AbortError"});
});

test("URL verification batches by scope, shares outstanding work, and respects each cancellation", async () => {
  const file = path.join(temp, "test-codex"), log = path.join(temp,"urls");
  const record = {enabled:true, transport:{type:"stdio", command:process.execPath,
    args:[path.resolve("tests/mcp-fixture.mjs")], env:{FIXTURE_QUERY_LOG:log}}};
  writeFileSync(file,"#!/usr/bin/env node\nconsole.log(" + JSON.stringify(JSON.stringify(record)) + ");", {mode:0o700});
  config.runner.codexBin = file;
  const urls = ["https://context.example/a", "https://context.example/b"];
  const controller = new AbortController();
  const first = verifySources("codex", "mcp:codex:unblocked", urls, controller.signal);
  const second = verifySources("codex", "mcp:codex:unblocked", urls, new AbortController().signal);
  controller.abort();
  await assert.rejects(first, {name:"AbortError"});
  const sources = await second;
  assert.deepEqual(sources.map(e => e.url), urls);
  const state = structuredClone(lesson);
  state.evidence.push(...sources);
  save(state);
  await authorize(state, true);
  assert.deepEqual(readFileSync(log,"utf8").trim().split("\n").map(s => JSON.parse(s)), [urls, urls]);
  sources[1].digest = "a different revision";
  await assert.rejects(authorize(state,true), /Stale external evidence/);
});
