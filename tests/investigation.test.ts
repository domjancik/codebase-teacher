import "./use-example";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fixture } from "./fixture";
const dir = mkdtempSync(path.join(tmpdir(), "investigate-"));
process.env.TEACHER_DATA_DIR = dir;
process.env.TEACHER_CHECKOUT_ROOT = dir;
const {
  wantsInvestigation,
  checkReport,
  wantsProposals,
  mergeInvestigationSources,
} = await import("../server/investigation");
const {
  newLesson,
  publicState,
  startTurn,
  resumeLesson,
  reopenInvestigation,
  isRunning,
  cancel,
} = await import("../server/lesson");
const { load, save } = await import("../server/store");
const { config } = await import("../server/config");

test("explicit verification escalates, lesson answers and opt-outs stay in Learn", () => {
  for (const text of [
    "Can you look beyond the guide, demo-mono, demo-cd, workflows?",
    "You can read them from the filesystem ~/dev/example/demo-*",
    "Can you verify the actual implementation?",
    "Is the guide accurate?",
  ])
    assert.ok(wantsInvestigation(text), text);
  for (const text of [
    "I think CI checks the files.",
    "Don't investigate yet",
    "What is an audit trail?",
    "Are you sure?",
    "Explain how release workflows work",
  ])
    assert.equal(wantsInvestigation(text), false, text);
});

test("investigation pins two repos, validates references, retries and resumes the original lesson", async (t) => {
  const a = fixture(),
    b = fixture();
  t.after(() => {
    for (const target of [dir, a.dir, b.dir])
      rmSync(target, { force: true, recursive: true });
  });
  b.git(
    "remote",
    "set-url",
    "origin",
    "git@github.com:Sample-org/demo-cd.git",
  );
  symlinkSync(b.dir, path.join(dir, "demo-cd"));
  symlinkSync(a.dir, path.join(dir, "dashboard"));
  writeFileSync(path.join(b.dir, "src/handler.ts"), "uncommitted");
  config.runner.codexBin = path.join(dir, "fixture");
  writeFileSync(
    config.runner.codexBin,
    "#!/usr/bin/env node\n" +
      "const p=JSON.parse(require('node:fs').readFileSync(0,'utf8').trim().split('\\n').pop());" +
      "const ids=p.evidence.filter(s=>s.path==='src/handler.ts').map(s=>s.id);" +
      "const result={title:'Handler',findings:[{kind:'implemented',text:'Handler awaits enqueue.',evidence:ids}],unknowns:[],proposals:[{change:'Test enqueue failure.',check:'Expect no 202 on rejection.',evidence:ids}]};" +
      "console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(result)}}))",
    { mode: 0o700 },
  );
  const lesson = await newLesson(a.input, "Explain", "codex", "Developer");
  lesson.state = "prediction";
  lesson.messages.push({
    id: "q",
    role: "teacher",
    time: Date.now(),
    text: "What does handler return?",
    evidence: [],
  });
  save(lesson);
  const id = lesson.id;
  async function finish() {
    for (let i = 0; i < 300 && isRunning(id); i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(isRunning(id), false);
    const result = publicState(load(id));
    assert.equal(result.state, "listening");
    return result.investigation!.reports.at(-1)!;
  }
  startTurn(
    id,
    "Check the actual implementation of handler in demo-cd and dashboard. What could we improve?",
    "answer",
  );
  const report = await finish();
  assert.equal(report.sources.length, 2);
  assert.equal(new Set(report.sources.map((s) => s.id)).size, 2);
  assert.deepEqual(load(id).investigation?.missing, ["dashboard"]);
  assert.ok(
    report.sources.every(
      (s) => s.text.includes("enqueue") && s.url?.includes(s.revision!),
    ),
  );
  assert.equal(report.proposals[0].check, "Expect no 202 on rejection.");
  assert.throws(
    () =>
      checkReport(
        id,
        { ...report, findings: [{ ...report.findings[0], kind: "tested" }] },
        report.sources,
      ),
    /unsupported citation/,
  );
  assert.throws(
    () =>
      checkReport(
        id,
        {
          ...report,
          proposals: [{ ...report.proposals[0], evidence: ["invented"] }],
        },
        report.sources,
      ),
    /unsupported citation/,
  );
  b.git("commit", "-am", "changed");
  startTurn(id, "What happens in handler?", "answer");
  cancel(id);
  startTurn(id, "", "retry");
  const follow = await finish();
  assert.deepEqual(follow.proposals, []);
  assert.doesNotMatch(
    load(id).investigation!.messages.at(-1)!.text,
    /Proposed improvement/,
  );
  const pins = load(id).investigation!.pins;
  const saved = mergeInvestigationSources(
    [],
    [report, follow],
    pins,
    "handler",
  );
  assert.equal(saved.length, 2);
  assert.equal(
    mergeInvestigationSources([], [report], pins.slice(0, 1), "handler").length,
    1,
  );
  assert.deepEqual(
    mergeInvestigationSources(
      [],
      [report],
      pins.map((p) => ({ ...p, head: "changed" })),
      "handler",
    ),
    [],
  );
  assert.equal(
    follow.sources.find((s) => s.repository.endsWith("demo-cd"))!.revision,
    b.head,
  );
  assert.equal(
    load(id).investigation!.messages.filter((m) => m.role === "learner").length,
    2,
  );
  startTurn(id, "resume lesson", "answer");
  assert.equal(publicState(load(id)).investigation, undefined);
  const snapshot = load(id);
  const links = [report, follow].map(({ id, title }) => ({ id, title, after: "q" }));
  assert.deepEqual(publicState(snapshot).tangents, links);
  delete snapshot.investigation!.reports[0].after;
  snapshot.messages.push({ ...snapshot.messages[0], id: "later", time: Date.now()+1 });
  assert.deepEqual(publicState(snapshot).tangents, links);
  for (const k of [
    "messages",
    "model",
    "board",
    "card",
    "evidence",
    "state",
    "view",
  ] as const)
    assert.deepEqual(load(id)[k], lesson[k]);
  assert.equal(
    (await reopenInvestigation(id)).investigation!.reports.length,
    2,
  );
  resumeLesson(id);
  startTurn(id, "handler", "investigate");
  resumeLesson(id);
  assert.equal(isRunning(id), false);
  assert.equal(load(id).state, "prediction");
});

test("advice is requested for a single turn, not implied by investigating", () => {
  for (const q of [
    "What could we improve?",
    "Please suggest fixes",
    "How should we address this?",
    "Any recommendations?",
  ])
    assert.equal(wantsProposals(q), true, q);
  for (const q of [
    "Verify the latest explanation",
    "you didnt answer about dev really",
    "What changes when the tag is missing?",
    "Does fix(alerts) change dev?",
    "No improvements, just check",
    "Can you verify the workflow?",
  ])
    assert.equal(wantsProposals(q), false, q);
});
