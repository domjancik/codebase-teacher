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
  authorize,
  exportCard,
  validate,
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
  b.git("remote", "set-url", "origin", "git@github.com:Sample-org/demo-cd.git");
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
  const links = [report, follow].map(({ id, title }) => ({
    id,
    title,
    after: "q",
  }));
  assert.deepEqual(publicState(snapshot).tangents, links);
  delete snapshot.investigation!.reports[0].after;
  snapshot.messages.push({
    ...snapshot.messages[0],
    id: "later",
    time: Date.now() + 1,
  });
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

  // Legacy reports lack the timeline anchor. Reuse their original evidence
  // even if a secondary checkout has since advanced.
  const legacy = load(id);
  const last = legacy.investigation!.reports.at(-1)!;
  delete last.after;
  last.unknowns = ["Delivery after enqueue remains unverified."];
  legacy.messages.push({
    id: "prior",
    role: "teacher",
    text: "Enqueue is unverified.",
    evidence: [],
    time: Date.now(),
  });
  save(legacy);
  const citations = last.findings[0].evidence;
  let prompt:
    | {
        investigations: import("../shared/types").InvestigationReport[];
        investigationRule: string;
        evidence: (import("../shared/types").EvidenceRef & { side: string })[];
      }
    | undefined;
  const correction = {
    title: "Queue handoff",
    goal: "Trace the handoff",
    scene: "timeline" as const,
    claims: [
      {
        text: "I missed this earlier. Both handlers await enqueue.",
        kind: "implemented" as const,
        evidence: citations,
      },
    ],
    assessments: [],
    question: "",
    owners: [],
    invariants: [],
    unknowns: last.unknowns,
    edges: [],
    scenarios: [],
    next: "listening" as const,
  };
  startTurn(id, "What did the investigation find?", "answer", {
    async *run(request) {
      prompt = JSON.parse(request.prompt);
      yield { type: "completed", value: correction };
    },
  });
  for (let i = 0; i < 300 && isRunning(id); i++)
    await new Promise((r) => setTimeout(r, 20));
  const resumed = load(id);
  assert.equal(resumed.state, "listening", resumed.messages.at(-1)?.text);
  assert.ok(prompt);
  assert.deepEqual(prompt.investigations[0].findings, last.findings);
  assert.deepEqual(prompt.investigations[0].unknowns, last.unknowns);
  assert.match(prompt.investigationRule, /correction/);
  assert.ok(!JSON.stringify(prompt.investigations).includes("proposals"));
  assert.equal(resumed.investigation?.open, false);
  assert.deepEqual(resumed.messages.at(-1)?.evidence, citations);
  const visible = publicState(resumed);
  for (const ref of last.sources.filter((s) => citations.includes(s.id))) {
    const sent: import("../shared/types").EvidenceRef & { side: string } =
      prompt.evidence.find((e) => e.id === ref.id)!;
    assert.equal(sent.repository, ref.repository);
    assert.equal(sent.side, "head or context");
    assert.equal(sent.revision, ref.revision);
    assert.equal(sent.text, ref.text);
    const saved = visible.evidence.find((e) => e.id === ref.id)!;
    assert.equal(saved.url, ref.url);
    assert.equal(saved.reportId, last.id);
    assert.equal(saved.start, ref.start);
    assert.equal(saved.end, ref.end);
  }
  assert.equal(resumed.messages.at(-1)?.investigationNotes?.[0].text, correction.claims[0].text);
  const tracked = structuredClone(resumed);
  tracked.target.pr = "https://github.com/fixture/dispatch/pull/17";
  tracked.messages.unshift({
    id: "intro", role:"teacher", time:0, text:"The handler changed.",
    evidence: [tracked.evidence[0].id], coveredTopics:["Scope of the change"],
  });
  const card = await exportCard(tracked);
  assert.match(card.recap, /I missed this earlier/);
  assert.equal(tracked.messages.at(-1)?.understoodTopic, undefined);
  assert.ok(
    card.sources.some(
      (e) => e.repository?.endsWith("demo-cd") && e.revision === b.head,
    ),
  );
  const guided = {
    ...resumed,
    target: {
      ...resumed.target,
      track: {
        repositoryId: "demo-mono",
        trackId: "demo",
        title: "Guide",
        description: "",
        paths: [],
        source: "pinned-guides" as const,
      },
    },
  };
  assert.doesNotThrow(() => validate(guided, correction, "guided"));
  assert.throws(
    () =>
      validate(
        guided,
        {
          ...correction,
          claims: [{ ...correction.claims[0], kind: "tested" }],
        },
        "guided",
      ),
    /separate evidence/,
  );
  const peer = resumed.evidence.find((e) => e.repository?.endsWith("demo-cd"))!;
  const original = peer.scope;
  peer.scope = a.dir;
  assert.throws(() => validate(resumed, correction, "guided"), /unverified/);
  await assert.rejects(authorize(resumed), /cannot be verified/);
  peer.scope = original;
  await authorize(resumed);
  rmSync(b.dir, { recursive: true, force: true });
  await assert.rejects(authorize(load(id)));
  await assert.rejects(exportCard(load(id)));
  const { savedFindings } = await import("../server/continuity");
  const { repositories } = await import("../server/local-runtime");
  const unavailable = await savedFindings(
    legacy,
    "handler",
    repositories,
    new AbortController().signal,
  );
  assert.equal(unavailable.reports.length, 0);
  assert.equal(unavailable.refs.size, 0);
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
