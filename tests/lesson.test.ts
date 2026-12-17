import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  chmodSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";
import type { Output, TeachingRunner } from "../server/runner";
import type { Lesson } from "../shared/types";
const temp = mkdtempSync(path.join(tmpdir(), "teacher-tests-"));
process.env.TEACHER_DATA_DIR = temp;
process.env.TEACHER_CONFIG = path.join(temp, "no-overrides.json");
const { config, workerEnv } = await import("../server/config");
const { pin, evidence } = await import("../server/git");
const { parseResult, runner } = await import("../server/runner");
const {
  newLesson,
  publicState,
  validate,
  refresh,
  authorize,
  exportCard,
  addScene,
  startTurn,
  switchProvider,
  cancel,
  events,
} = await import("../server/lesson");
const { load, save } = await import("../server/store");
const f = fixture();
after(() => {
  rmSync(f.dir, { recursive: true, force: true });
  rmSync(temp, { recursive: true, force: true });
});
config.runner.codexBin = path.join(temp, "no-codex");
config.runner.claudeBin = path.join(temp, "no-claude");
const l = await newLesson(f.input, "Teach-back", "codex", "Developer");
const ref = l.evidence.find(
  (e) => e.kind === "code" && e.path === "src/handler.ts",
)!;
const workerRef = l.evidence.find(
  (e) => e.kind === "code" && e.path === "src/worker.ts",
)!;
const expected = {
  text: "The handler returns 202 after enqueue.",
  kind: "implemented" as const,
  evidence: [ref.id],
};
const out: Output = {
  edges: [],
  scenarios: [],
  claims: [expected],
  assessments: [],
  question: "What would the caller observe if the worker paused?",
  scene: "timeline",
  title: "Caller boundary",
  goal: "Accept a job",
  owners: ["Handler"],
  invariants: ["Acknowledge after enqueue"],
  unknowns: [],
  next: "prediction",
};
const clone = (): Lesson => structuredClone(l);
const check = (v: Output, lesson = clone()) => validate(lesson, v, "answer");
const waitEvent = (id: string, type: string) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      events.off(id, done);
      reject(Error("Event timeout"));
    }, 12000);
    const done = (e: { type: string }) => {
      if (e.type === type) {
        clearTimeout(timer);
        events.off(id, done);
        resolve();
      }
    };
    events.on(id, done);
  });
test("unset target boots and reports a picker error at resolution", async () => {
  assert.equal(config.target.checkoutPath, null);
  await assert.rejects(pin(config.target, "Explain", "Dev"), /Choose a local/);
  assert.equal(workerEnv().OPENAI_API_KEY, undefined);
});
test("head-only pins the Git object and ignores a dirty worktree", async () => {
  const dirty = path.join(f.dir, "src/handler.ts"),
    saved = readFileSync(dirty);
  try {
    writeFileSync(dirty, "uncommitted secret text");
    const t = await pin({ ...f.input, baseRef: null }, "Explain", "Dev");
    assert.equal(t.head, f.head);
    assert.equal(t.mergeBase, null);
    assert.ok(
      (await evidence(t)).some((e) => e.text.includes("queue.enqueue")),
    );
    assert.equal(readFileSync(dirty, "utf8"), "uncommitted secret text");
  } finally {
    writeFileSync(dirty, saved);
  }
});
test("resolves PR numbers, URLs, fork heads and rejects a mismatched identity", async () => {
  const meta = async (repo: string, n: string) => {
    assert.equal(n, "17");
    return {
      base: { repo: { html_url: "https://" + repo }, sha: f.base },
      head: {
        repo: { html_url: "https://github.com/fixture/dispatch" },
        sha: f.head,
      },
    };
  };
  for (const pr of [
    17,
    "https://github.com/fixture/dispatch/pull/17",
    "https://github.com/upstream/dispatch/pull/17",
  ]) {
    const target = await pin(
      { ...f.input, pr, baseRef: null, headRef: null },
      "Explain",
      "Dev",
      meta,
    );
    assert.equal(target.mergeBase, f.base);
    assert.equal(target.head, f.head);
    assert.match(target.pr!, /pull\/17$/);
  }
  await assert.rejects(
    pin(
      { ...f.input, pr: "https://github.com/other/project/pull/17" },
      "Explain",
      "Dev",
      async () => ({
        base: { repo: { html_url: "https://github.com/other/project" } },
        head: { repo: { html_url: "https://github.com/other/fork" } },
      }),
    ),
    /match/,
  );
  await assert.rejects(
    pin({ ...f.input, pr: "-1" }, "Explain", "Dev"),
    /positive/,
  );
});
test("explicit refs work offline and missing objects identify the required ref", async () => {
  const target = await pin(
    { ...f.input, pr: "https://github.com/fixture/dispatch/pull/2" },
    "Explain",
    "Dev",
    async () => {
      throw Error("must not query");
    },
  );
  assert.equal(target.head, f.head);
  await assert.rejects(
    pin({ ...f.input, headRef: "absent-tip" }, "Explain", "Dev"),
    /Missing commit absent-tip/,
  );
});
test("teach-back hides code and private model until an accepted turn", () => {
  assert.deepEqual(publicState(l).evidence, []);
  assert.equal("model" in publicState(l), false);
  assert.match(l.messages[0].text, /in your own words/);
});
test("reviewed teach-back fixtures: accurate, paraphrased, wrong, ambiguous and unresolved", async (t) => {
  type Case = {
    answer: string;
    status: "supported" | "incomplete" | "conflicting" | "not verifiable";
    feedback: string;
    ref?: string;
    quote?: string;
    clarify?: boolean;
  };
  const cases: Case[] = [
    {
      answer: "It returns 202 after enqueue succeeds.",
      status: "supported",
      feedback: "You identified the return boundary.",
      ref: ref.id,
    },
    {
      answer:
        "The caller gets an acceptance receipt once the queue takes the task.",
      status: "supported",
      feedback:
        "Your handoff explanation captures the caller-visible behavior.",
      ref: ref.id,
    },
    {
      answer: "The worker owns the write.",
      status: "supported",
      feedback: "The worker awaits the storage write.",
      ref: workerRef.id,
    },
    {
      answer: "The handler waits for the worker write.",
      status: "conflicting",
      feedback: "The handler returns after enqueue.",
      ref: ref.id,
      quote: "await queue.enqueue(job);",
    },
    {
      answer: "It still returns 200.",
      status: "conflicting",
      feedback: "The pinned handler returns 202.",
      ref: ref.id,
      quote: "return { status: 202 };",
    },
    {
      answer: "A worker pause prevents a response even if enqueue resolves.",
      status: "conflicting",
      feedback: "Successful enqueue reaches the return statement.",
      ref: ref.id,
      quote: "return { status: 202 };",
    },
    {
      answer: "It is asynchronous.",
      status: "incomplete",
      feedback: "Specify which operation the handler awaits.",
      ref: ref.id,
    },
    {
      answer: "The worker does something later.",
      status: "incomplete",
      feedback: "Identify the worker-owned operation.",
      ref: workerRef.id,
    },
    {
      answer: "The cash takes it.",
      status: "not verifiable",
      feedback: "Which symbol did you mean by cash?",
      clarify: true,
    },
    {
      answer: "The team did it to reduce cost.",
      status: "not verifiable",
      feedback: "The design rationale needs a team source.",
    },
    {
      answer: "Retries always happen in production.",
      status: "not verifiable",
      feedback: "The bundle has no production observation or retry policy.",
    },
    {
      answer: "The ticket promises synchronous completion.",
      status: "not verifiable",
      feedback: "The stated intent and the return path need reconciliation.",
    },
  ];
  for (const c of cases)
    await t.test(c.answer, () => {
      const assessment = {
        status: c.status,
        feedback: c.feedback,
        evidence: c.ref ? [c.ref] : [],
        quote: c.quote ?? "",
      };
      const v: Output = {
        ...out,
        claims: c.clarify ? [] : out.claims,
        assessments: [assessment],
        next: c.clarify ? "clarify" : c.ref ? "prediction" : "open",
        question: c.clarify ? "Which symbol did you mean?" : out.question,
      };
      const accepted = check(v);
      assert.equal(accepted.assessments[0].status, c.status);
      if (c.status === "conflicting") {
        assert.ok(accepted.assessments[0].evidence.length);
        assert.ok(ref.text.includes(c.quote!));
      }
      if (c.clarify) assert.equal(accepted.board, null);
    });
});
test("rejects unsupported corrections, stale sources, an unknown reference, and incorrect quotations", () => {
  const correction = {
    status: "conflicting" as const,
    feedback: "Handler returns after enqueue.",
    quote: "await queue.enqueue(job);",
    evidence: [ref.id],
  };
  for (const a of [
    { ...correction, evidence: [] },
    { ...correction, evidence: ["absent"] },
    { ...correction, quote: "invented code" },
  ])
    assert.throws(() => check({ ...out, assessments: [a] }));
  for (const freshness of ["stale", "unverified"] as const) {
    const x = clone();
    x.evidence.find((e) => e.id === ref.id)!.freshness = freshness;
    assert.throws(
      () => check({ ...out, assessments: [correction] }, x),
      /unverified/,
    );
  }
  const x = clone();
  x.evidence.find((e) => e.id === ref.id)!.revision = "wrong";
  assert.throws(() => check(out, x));
  assert.throws(
    () => check({ ...out, assessments: [correction, correction] }),
    /one correction/,
  );
  assert.throws(
    () =>
      check({
        ...out,
        claims: [{ ...expected, kind: "unresolved" }],
        assessments: [correction],
      }),
    /unambiguous/,
  );
});
test("explain enforces quiz opt out and contextual evidence cannot establish implementation", () => {
  const x = clone();
  x.target.mode = "Explain";
  assert.throws(() => check(out, x), /quiz/);
  x.evidence.find((e) => e.id === ref.id)!.kind = "context";
  assert.throws(() => check({ ...out, question: "" }, x), /pinned Git/);
});
test("versioned scene hits, reanchors on unrelated revisions, and invalidates changed dependencies", async () => {
  const x = clone(),
    scene = check(out, x).board!;
  addScene(x, scene);
  assert.equal(x.metrics.misses, 1);
  addScene(x, scene);
  assert.equal(x.metrics.hits, 1);
  writeFileSync(path.join(f.dir, "notes.md"), "Unrelated edit");
  f.git("add", "notes.md");
  f.git("commit", "-qm", "Unrelated edit");
  const updated = await refresh(l.id);
  assert.equal(updated.target.head, f.head);
  assert.notEqual(updated.latest, null);
  const next = await newLesson(f.input, "Teach-back", "codex", "Dev");
  addScene(next, { ...scene, revision: next.target.head });
  assert.equal(next.metrics.hits, 1);
  assert.equal(next.board[0].revision, next.target.head);
  next.evidence.find((e) => e.id === ref.id)!.digest = "different-blob";
  addScene(next, { ...scene, revision: next.target.head });
  assert.equal(next.metrics.misses, 1);
});
test("export includes sources and open decisions and excludes transcript; restricted scope fails closed", async () => {
  const x = clone();
  x.messages.push({
    id: "p",
    role: "learner",
    time: 0,
    text: "private learner answer",
    evidence: [],
  });
  x.card.recap = expected.text;
  x.card.sources = [ref.id];
  const card = await exportCard(x);
  assert.equal(card.sources[0].revision, f.head);
  assert.doesNotMatch(JSON.stringify(card), /private learner answer/);
  x.evidence[0].kind = "context";
  await assert.rejects(exportCard(x), /restricted/);
  x.evidence[0].retrieved = "2000-01-01";
  await assert.rejects(authorize(x));
  x.target.checkout = "/absent/checkout";
  await assert.rejects(exportCard(x));
});
test("both adapters normalize structured stdout and cancel the spawned process", async (t) => {
  for (const p of ["codex", "claude"] as const)
    await t.test(p, async () => {
      const file = path.join(temp, "mock-" + p),
        raw =
          p === "codex"
            ? JSON.stringify({
                type: "item.completed",
                item: { type: "agent_message", text: JSON.stringify(out) },
              })
            : JSON.stringify({ structured_output: out });
      const write = (s: string) => {
        writeFileSync(file, "#!/usr/bin/env node\n" + s);
        chmodSync(file, 0o700);
      };
      write(
        'if(process.env.OPENAI_API_KEY) process.exit(2); process.stdin.resume(); process.stdin.on("end",()=>console.log(' +
          JSON.stringify(raw) +
          "));",
      );
      const adapter = runner(p, file),
        res = [];
      for await (const e of adapter.run(
        { prompt: "Synthetic" },
        new AbortController().signal,
      ))
        res.push(e);
      assert.equal(res.at(-1)?.type, "completed");
      assert.throws(() => parseResult(p, "invalid json"));
      write("process.stdin.resume();setInterval(()=>{},5000);");
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 100);
      const ev = [];
      for await (const e of adapter.run(
        { prompt: "Cancel" },
        controller.signal,
      ))
        ev.push(e);
      assert.equal(ev.at(-1)?.type, "cancelled");
    });
});
test("schema failure supports retry; provider switch excludes late completion and preserves transcript", async () => {
  const x = await newLesson(f.input, "Teach-back", "codex", "Dev");
  const fails: TeachingRunner = {
    async *run() {
      yield {
        type: "failed",
        reason: "Invalid structured reply. Retry this turn.",
      };
    },
  };
  const failed = waitEvent(x.id, "failed");
  startTurn(x.id, "I think it waits.", "answer", fails);
  await failed;
  assert.equal(load(x.id).state, "error");
  const adapter: TeachingRunner = {
    async *run() {
      yield { type: "completed", value: out };
    },
  };
  const finished = waitEvent(x.id, "completed");
  startTurn(x.id, "", "retry", adapter);
  await finished;
  assert.ok(load(x.id).board.length);
  let go!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => {
      go = r;
    }),
    ready = new Promise<void>((r) => {
      entered = r;
    });
  const late: TeachingRunner = {
    async *run() {
      entered();
      await gate;
      yield {
        type: "completed",
        value: { ...out, question: "Discard this late reply?" },
      };
    },
  };
  startTurn(x.id, "Check again", "answer", late);
  await ready;
  switchProvider(x.id, "claude");
  const before = load(x.id);
  go();
  await new Promise((r) => setTimeout(r, 20));
  const after = load(x.id);
  assert.deepEqual(after.messages, before.messages);
  assert.equal(after.provider, "claude");
  assert.deepEqual(after.board, before.board);
  const cancelled = waitEvent(x.id, "cancelled");
  startTurn(x.id, "New research", "research", late);
  cancel(x.id);
  await cancelled;
  assert.equal(load(x.id).active, null);
});
test("discovers real MCP schemas on the selected connection and performs both allowed reads", async () => {
  const { contextQuery } = await import("../server/context");
  const file = path.join(temp, "mock-retrieval-cli"),
    cli = config.runner.codexBin,
    via = config.unblocked.via;
  const record = {
    enabled: true,
    transport: {
      type: "stdio",
      command: process.execPath,
      args: [path.resolve("tests/mcp-fixture.mjs")],
    },
  };
  writeFileSync(
    file,
    "#!/usr/bin/env node\nconsole.log(" +
      JSON.stringify(JSON.stringify(record)) +
      ");",
  );
  chmodSync(file, 0o700);
  config.runner.codexBin = file;
  config.unblocked.via = "codex";
  try {
    const signal = new AbortController().signal;
    const found = await contextQuery(
      "claude",
      "What intent is documented?",
      null,
      signal,
    );
    assert.equal(found[0].scope, "mcp:codex:unblocked");
    assert.equal(found[0].revision, null);
    assert.equal(found[0].kind, "context");
    const again = await contextQuery("claude", "", found[0].url, signal);
    assert.equal(again[0].digest, found[0].digest);
    const lesson = clone();
    lesson.id = crypto.randomUUID();
    lesson.evidence.push(found[0]);
    save(lesson);
    await authorize(lesson, true);
    assert.ok(load(lesson.id).evidence.some((e) => e.scope === found[0].scope));
    await assert.rejects(exportCard(lesson), /restricted/);
  } finally {
    config.runner.codexBin = cli;
    config.unblocked.via = via;
  }
});
test("deleted files cite the base blob and never appear as head code", async () => {
  const repo = fixture();
  try {
    repo.git("rm", "src/worker.ts");
    repo.git("commit", "-qm", "Remove worker");
    const target = await pin(
        { ...repo.input, baseRef: repo.head },
        "Explain",
        "Developer",
      ),
      refs = await evidence(target);
    const removed = refs.find((e) => e.path === "src/worker.ts");
    assert.equal(removed?.kind, "diff");
    assert.equal(removed?.anchorRevision, repo.head);
    assert.ok(removed?.url?.includes(repo.head));
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test("Explain keeps sourced behavior when the design rationale is missing", async () => {
  const x = await newLesson(
    { ...f.input, pr: "https://github.com/fixture/dispatch/pull/17" },
    "Explain", "codex", "Dev",
  );
  const intent = {
    text: "The team chose this to reduce cost.",
    kind: "intended" as const,
    evidence: [ref.id],
  };
  const adapter: TeachingRunner = {
    async *run({ prompt }) {
      const task = JSON.parse(prompt);
      assert.equal(task.pullRequest, x.target.pr);
      assert.equal(task.mergeBase, f.base);
      yield {
        type: "completed",
        value: {
          ...out, goal: intent.text, title: intent.text, question: "",
          scene: "graph", claims: [intent, expected],
          edges: [{ from: 0, to: 1 }],
          scenarios: [{ name: intent.text, steps: [0, 1] }],
          unknowns: ["The worker deployment is unknown."],
        },
      };
    },
  };
  const finished = waitEvent(x.id, "completed");
  startTurn(x.id, "", "explain", adapter);
  await finished;
  const saved = load(x.id);
  assert.equal(saved.messages.at(-1)?.text, expected.text);
  assert.deepEqual(saved.model?.steps, [expected]);
  assert.deepEqual(saved.card.sources, [ref.id]);
  assert.equal(saved.board[0].steps[0].label, expected.text);
  assert.ok(!JSON.stringify(saved).includes(intent.text));
  assert.ok(saved.card.decisions.includes("The worker deployment is unknown."));
  assert.match(saved.card.decisions.join(" "), /reason for the change/);
});

test("guided Explain recovery keeps optional checks and reindexes surviving topics", async () => {
  for (const checks of [true, false]) {
    const x = await newLesson({...f.input,baseRef:null}, "Explain", "codex", "Dev");
    x.target.track = {trackId:"application-shell",topics:["Dashboard boot","Routing","Layout"],repositoryId:"dashboard",paths:["src"],
      title:"Dashboard",description:"Boot and routes"};
    x.checks = checks;
    save(x);
    const question = "What does the handler wait for?";
    const finished = waitEvent(x.id, "completed");
    startTurn(x.id, "", "explain", {
      async *run() {
        yield {type:"completed", value:{
          ...out, question, flow: [],
          claims:[{text:"The team wanted lower latency.",kind:"intended",evidence:[ref.id]}, expected],
          introduced:{topic:"Routing",claim:1},
          coverage:[{topic:"Dashboard boot",claim:0}],
        }};
      },
    });
    await finished;
    const reply = load(x.id).messages.at(-1)!;
    assert.equal(reply.text, checks ? expected.text + "\n\n" + question : expected.text);
    assert.deepEqual(reply.coveredTopics, []);
    assert.deepEqual(reply.startedTopics, ["Routing"]);
    assert.equal(reply.topicNotes?.[0].text,expected.text);
  }
});

test("Explain requests concrete behavior when the first draft contains only intent", async () => {
  const x = await newLesson(f.input, "Explain", "codex", "Dev");
  let calls = 0;
  const adapter: TeachingRunner = {
    async *run({ prompt }) {
      calls++;
      if (calls === 2) assert.match(JSON.parse(prompt).correction, /implemented/);
      yield {
        type: "completed",
        value: {
          ...out, question: "",
          claims: calls === 1
            ? [{ text: "The team wanted lower latency.", kind: "intended", evidence: [] }]
            : [expected],
        },
      };
    },
  };
  const finished = waitEvent(x.id, "completed");
  startTurn(x.id, "", "explain", adapter);
  await finished;
  assert.equal(calls, 2);
  assert.equal(load(x.id).messages.at(-1)?.text, expected.text);
});

test("large PR overviews include the main implementation as well as tests and documentation", async () => {
  const repo = fixture();
  try {
    for (let i = 0; i < 16; i++) {
      writeFileSync(path.join(repo.dir, "src", "case" + i + ".test.ts"), "export {};\n");
    }
    writeFileSync(path.join(repo.dir, "src", "migration.sql"), "CREATE TABLE entries (id INT);\n");
    writeFileSync(path.join(repo.dir, "README.md"), "The database stores entries.\n");
    repo.git("add", ".");
    repo.git("commit", "-qm", "Add storage and coverage");
    const target = await pin(
      { ...repo.input, baseRef: repo.head, pr: "https://github.com/fixture/dispatch/pull/17" },
      "Explain", "Dev",
    );
    const diffs = (await evidence(target)).filter((e) => e.kind === "diff");
    assert.ok(diffs.some((e) => e.path === "src/migration.sql"));
    assert.ok(diffs.some((e) => e.path === "README.md"));
    assert.ok(diffs.some((e) => e.path.endsWith(".test.ts")));
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test("retry of an unanswered diagram request reads pinned table declarations and links the graph to chat", async () => {
  const repo = fixture();
  try {
    const migration = "src/migration.sql";
    writeFileSync(path.join(repo.dir, migration), [
      "CREATE SCHEMA store;",
      ...Array(100).fill("-- padding"),
      "CREATE TABLE store.orders (id INT);",
    ].join("\n"));
    repo.git("add", migration);
    repo.git("commit", "-qm", "Add store schema");
    const x = await newLesson(repo.input, "Explain", "codex", "Developer");
    const before = x.board[0];
    x.view = { scene: before.id, step: before.steps[0].id, pinned: true };
    x.model = { goal: "Prior turn", steps: [], owners: [], invariants: [], unknowns: [] };
    x.evidence = x.evidence.filter((e) => e.path !== migration || before.evidence.includes(e.id));
    const question = "Can you make a diagram of the new schemas in this PR?";
    x.messages.push({ id: "learner", role: "learner", text: question, time: Date.now(), evidence: [] });
    save(x);
    const done = waitEvent(x.id, "completed");
    startTurn(x.id, "", "retry", {
      async *run({ prompt, diagram }) {
        assert.equal(diagram, true);
        const payload = JSON.parse(prompt);
        const sources = payload.evidence as Lesson["evidence"];
        const schema = sources.find((e) => e.path === migration && e.text === "CREATE SCHEMA store;")!;
        const table = sources.find((e) => e.path === migration && e.start === 102 && e.text.startsWith("CREATE TABLE"))!;
        yield { type: "completed", value: {
          ...out, scene: "graph", question: "",
          claims: [
            { node: "store", text: "The migration creates store.", kind: "implemented", evidence: [schema.id] },
            { node: "orders", text: "The orders table is in store.", kind: "implemented", evidence: [table.id] },
          ],
          edges: [{ from: 0, to: 1, label: "contains" }],
        } };
      },
    });
    await done;
    const saved = load(x.id);
    const graph = saved.board[0];
    assert.equal(saved.messages.at(-1)?.sceneId, graph.id);
    assert.equal(graph.type, "graph");
    assert.deepEqual(graph.steps.map((s) => s.node), ["store", "orders"]);
    assert.equal(graph.edges[0].label, "contains");
    assert.equal(saved.view?.scene, before.id);
    assert.equal(saved.messages.filter((m) => m.text === question).length, 1);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test("a runner that stops before delivering a reply leaves a retryable turn", async () => {
  const x = await newLesson(f.input, "Explain", "codex", "Developer");
  const done = waitEvent(x.id, "failed");
  startTurn(x.id, "Explain the handler.", "answer", {
    async *run() { yield { type: "started" }; },
  });
  await done;
  const saved = load(x.id);
  assert.equal(saved.active, null);
  assert.equal(saved.state, "error");
  assert.match(saved.messages.at(-1)!.text, /Retry this turn/);
});

test("partial teach-back credits the learner and leaves the reference path private", async () => {
  const x = await newLesson(f.input, "Teach-back", "codex", "Dev");
  const original = {goal:"Trace this change",steps:[expected],owners:[],invariants:[],unknowns:[]};
  x.model = original;
  save(x);
  const done = waitEvent(x.id, "completed");
  startTurn(x.id, "The handler puts the job on a queue.", "answer", {
    async *run({coaching}) {
      assert.equal(coaching, true);
      yield { type:"completed", value:{
        ...out, coachingMove:"invite continuation", claims:[expected],
        assessments:[
          {status:"supported", feedback:"Yes, it enqueues the job.", quote:"", evidence:[ref.id]},
          {status:"incomplete", feedback:"The worker then writes it.", quote:"", evidence:[workerRef.id]},
        ],
        question:"What happens next?",
      }};
    },
  });
  await done;
  const saved=load(x.id);
  assert.equal(saved.messages.at(-1)?.text, "Yes, it enqueues the job.\n\nWhat happens next?");
  assert.deepEqual(saved.messages.at(-1)?.evidence,[ref.id]);
  assert.equal(saved.board.length,0);
  assert.equal(saved.card.recap,x.card.recap);
  assert.deepEqual(saved.model,original);
  assert.equal(saved.state,"listening");
});

test("steering interrupts a pending answer and scopes ongoing directions to the lesson", async () => {
  const x = await newLesson(f.input, "Teach-back", "codex", "Dev");
  x.model = { goal: "Trace a job", steps: [expected], owners: [], invariants: [], unknowns: [] };
  save(x);
  let release!: () => void, entered!: () => void;
  const waiting = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  startTurn(x.id, "Walk me through the worker.", "answer", {
    async *run() {
      entered();
      await gate;
      yield { type: "completed", value: out };
    },
  });
  assert.equal(publicState(load(x.id)).phase, "retrieving");
  await waiting;
  assert.equal(publicState(load(x.id)).phase, "composing");
  const turn = async (text: string, direction: string | null, expectedPrior: string) => {
    const completed = waitEvent(x.id, "completed");
    startTurn(x.id, text, "answer", {
      async *run({prompt, steering}) {
        assert.equal(steering, true);
        assert.equal(JSON.parse(prompt).standingDirections, expectedPrior);
        yield { type: "completed", value: {
          ...out, learnerIntent: "hint only", updatedDirections: direction,
          assessments: [{status:"incomplete", feedback:"Premature feedback", quote:"", evidence:[ref.id]}],
          question: "Which component receives the job?",
        }};
      },
    });
    await completed;
  };
  const preference = "Ask one short question at a time.";
  await turn("Actually, stay on the queue and give me one hint. Keep questions short from now on.", preference, "");
  release();
  await new Promise<void>((resolve) => setImmediate(resolve));
  const guided = load(x.id);
  assert.equal(publicState(guided).phase, null);
  assert.equal(guided.messages.at(-1)?.text, "Which component receives the job?");
  assert.deepEqual(guided.messages.at(-1)?.assessments, []);
  assert.deepEqual(guided.model, x.model);
  assert.equal(guided.board.length, 0);
  assert.equal(guided.messages.filter((m) => m.role === "teacher").length, x.messages.length + 1);
  // Exercise history compaction as well as persistence through save/load.
  for (let i = 0; i < 18; i++)
    guided.messages.push({id:String(i),role:"teacher",text:"Earlier exchange",time:i,evidence:[]});
  save(guided);
  await turn("Just this once, give me a hint.", null, preference);
  await turn("Clear my preference.", "", preference);
  await turn("Give me a hint.", null, "");
});

test("approved teacher audio yields bytes before synthesis finishes and caches the complete clip", async () => {
  const {speechAudio, previewSpeech} = await import("../server/voice");
  const x = await newLesson(f.input, "Teach-back", "codex", "Developer");
  const opening = x.messages[0];
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.OPENAI_API_KEY;
  let finish!: () => void, requests = 0;
  try {
    process.env.OPENAI_API_KEY = "test-voice-only";
    const voices: string[] = [];
    globalThis.fetch = async (_url, options) => {
      voices.push(JSON.parse(String(options?.body)).voice);
      requests++;
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Uint8Array.of(1, 2));
          finish = () => { controller.enqueue(Uint8Array.of(3)); controller.close(); };
        },
      }));
    };
    const signal = new AbortController().signal;
    const audio = await speechAudio(x, opening.id, signal);
    assert.ok(!Array.isArray(audio));
    assert.deepEqual((await audio.next()).value, Buffer.from([1, 2]));
    finish();
    assert.deepEqual((await audio.next()).value, Buffer.from([3]));
    assert.equal((await audio.next()).done, true);
    assert.deepEqual(await speechAudio(x, opening.id, signal), [Buffer.from([1, 2, 3])]);
    assert.equal(requests, 1);
    const alternate = await speechAudio(x, opening.id, signal, undefined, undefined, "cedar");
    assert.ok(!Array.isArray(alternate));
    finish();
    for await (const chunk of alternate) assert.ok(chunk.length);
    await speechAudio(x, opening.id, signal, undefined, undefined, "cedar");
    assert.deepEqual(voices, ["coral", "cedar"]);
    for (const voice of ["cedar", "coral"] as const) {
      const sample = await previewSpeech(voice, signal);
      assert.ok(!Array.isArray(sample));
      finish();
      for await (const chunk of sample) assert.ok(chunk.length);
      assert.deepEqual(await previewSpeech(voice, signal), [Buffer.from([1, 2, 3])]);
    }
    assert.deepEqual(voices, ["coral", "cedar", "cedar", "coral"]);
    await assert.rejects(speechAudio(x, opening.id, signal, 1, "expired"), /Reconnect/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

test("a detailed answer keeps every claim, assessment and board step", async () => {
  const lesson = await newLesson(f.input, "Teach-back", "codex", "Developer");
  const claims = Array.from({length: 14}, (_, i) => ({
    ...expected, text: `Point ${i + 1}. ` + expected.text.repeat(9),
  }));
  const assessments = claims.slice(0, 11).map(c => ({
    status: "supported" as const, feedback: c.text.slice(0, 75), quote: "", evidence: [ref.id],
  }));
  const detailed: Output = { ...out, claims, assessments, question: "", scene: "graph",
    edges: [{from: 0, to: 13}], scenarios: [{name: "Last point", steps: [13]}] };
  const done = waitEvent(lesson.id, "completed");
  startTurn(lesson.id, "Please go into detail.", "answer", {
    async *run() { yield {type: "completed", value: detailed}; },
  });
  await done;
  const saved = load(lesson.id);
  const reply = saved.messages.at(-1)!;
  assert.equal(reply.extended, true);
  assert.deepEqual(reply.assessments, assessments);
  assert.equal(reply.text, [...assessments.map(a => a.feedback), ...claims.map(c => c.text)].join("\n\n"));
  assert.ok(reply.text.length > 4000);
  assert.equal(saved.board[0].steps.length, claims.length);
  assert.deepEqual(saved.board[0].scenarios?.[0].steps, [saved.board[0].steps.at(-1)!.id]);
  assert.throws(() => check({...detailed, claims: [...claims, {...expected, evidence: ["missing"]}]}),
    /unverified evidence/);
});

test("whole-reply narration streams every part of a long answer", async t => {
  const {speechAudio} = await import("../server/voice");
  const lesson = clone();
  const message = lesson.messages[0];
  message.text = "A long source description. ".repeat(210) + "😀".repeat(2200);
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-fixture";
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  });
  const inputs: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    const {input} = JSON.parse(String(options.body));
    inputs.push(input);
    return new Response(input);
  });
  const audio = await speechAudio(lesson, message.id, new AbortController().signal);
  const chunks = [];
  for await (const chunk of audio) chunks.push(chunk);
  assert.ok(inputs.length > 1);
  assert.ok(inputs.every(part => part.length <= 4000 && Buffer.from(part).toString() === part));
  assert.equal(Buffer.concat(chunks).toString(), message.text);
});

test("a streamed claim is visible only after validation and disappears on cancellation", async () => {
  const x = await newLesson(f.input, "Explain", "codex", "Developer");
  const claim = { ...expected, text: 'The handler returns {"status": 202} after enqueue.' };
  const visible = waitEvent(x.id, "partial");
  const turn = startTurn(x.id, "", "explain", {
    async *run({onDelta}, signal) {
      const payload = JSON.stringify({assessments: [], claims: [claim, {...claim, evidence:["missing"]}]});
      for (const char of payload) onDelta!(char);
      await new Promise(resolve => signal.addEventListener("abort", resolve, {once: true}));
      yield {type:"cancelled"};
    },
  });
  await visible;
  const state = publicState(load(x.id));
  assert.equal(state.partial?.id, turn);
  assert.equal(state.partial?.text, claim.text);
  assert.ok(!state.messages.some(m => m.id === turn));
  cancel(x.id);
  assert.equal(publicState(load(x.id)).partial, undefined);
});

test("expanding a node preserves the old diagram and pins the selected evidence in the prompt", async () => {
  const x = await newLesson(f.input, "Explain", "codex", "Developer");
  const graph: Output = { ...out, question: "", scene:"graph", claims:[
    {...expected, node:"Handler"},
    {text:"The worker writes the job.", node:"Worker", kind:"implemented", evidence:[workerRef.id]},
  ], edges:[{from:0,to:1,label:"queues"}]};
  const original = validate(x, graph, "explain").board!;
  addScene(x, original);
  save(x);
  const done = waitEvent(x.id, "completed");
  startTurn(x.id, "Expand Handler", "explain", {
    async *run({prompt,diagram}) {
      const data = JSON.parse(prompt);
      assert.equal(diagram,true);
      assert.equal(data.focusNode.node,"Handler");
      assert.equal(data.connectedNodes[0].to,"Worker");
      assert.equal(data.evidence[0].id,ref.id);
      yield {type:"completed",value:{...graph,edges:[{from:0,to:1,label:"enqueues for"}]}};
    },
  }, undefined, {scene:original.id,step:original.steps[0].id,expand:true});
  await done;
  const saved = load(x.id);
  assert.equal(saved.board[0].parentId, original.id);
  assert.notEqual(saved.board[0].id, original.id);
  assert.ok(saved.board.some(s => s.id === original.id));
  assert.equal(saved.messages.at(-1)?.sceneId, saved.board[0].id);
});

test("Explain streams the same grounded route and pace that are committed", async () => {
  const x = await newLesson(f.input, "Explain", "codex", "Developer");
  x.pace = "slower";
  save(x);
  const done = waitEvent(x.id, "completed");
  const value: Output = {
    ...out,
    learnerIntent: "answer or question",
    flow: [
      {owner:"API",name:"Handler",via:"start",action:"Accept",claim:0},
      {owner:"Jobs",name:"Queue",via:"queue",action:"Enqueue",claim:0},
      {owner:"Jobs",name:"Worker",via:"call",action:"Process",claim:1},
    ],
    claims:[expected,{...expected,text:"The worker processes the job.",evidence:[workerRef.id]}],
  };
  let preview: ReturnType<typeof publicState> | undefined;
  startTurn(x.id, "Draw the communication flow", "answer", {
    async *run({prompt, guided, diagram, onDelta}) {
      assert.equal(JSON.parse(prompt).pacing.pace,"slower");
      assert.ok(guided && !diagram);
      onDelta!(JSON.stringify({learnerIntent:value.learnerIntent,assessments:[],flow:value.flow,claims:value.claims}));
      preview = publicState(load(x.id));
      yield {type:"completed",value};
    },
  });
  await done;
  const saved = load(x.id);
  assert.equal(preview?.partial?.text,expected.text);
  assert.equal(preview?.partial?.sceneId,preview?.board[0].id);
  assert.deepEqual(preview?.board[0].flow,value.flow!.slice(0,2));
  assert.deepEqual(saved.board[0].flow,preview?.board[0].flow);
  assert.equal(saved.messages.at(-1)?.text,expected.text);
});

test("Explain checklist follows delivered claims across detours, pacing and revisions", async()=>{
  const {lessonProgress}=await import("../shared/progress");
  const x=await newLesson({...f.input,baseRef:null},"Explain","codex","Developer");
  x.target.track={trackId:"application-shell",topics:["Dashboard boot","Routing","Layout"],repositoryId:"dashboard",paths:["src"],title:"Dashboard",description:"Boot and routes"};
  x.pace="slower";
  x.checks=false;
  save(x);
  const topics=lessonProgress(x)!.topics;
  async function step(text:string, index:number, revises?:string) {
    const done=waitEvent(x.id,"completed");
    const next=lessonProgress(load(x.id))!.next;
    startTurn(x.id,text,"answer",{
      async *run({prompt,tracked}){
        assert.ok(tracked);
        if(!revises)assert.equal(JSON.parse(prompt).checklist.next,next ?? null);
        yield {type:"completed",value:{...out,flow:[],learnerIntent:"answer or question",claims:[expected,expected],
          coverage:[{topic:topics[index]??"Unknown",claim:0},{topic:topics[1],claim:1}]}};
      }
    },revises);
    await done;
    return lessonProgress(load(x.id))!;
  }
  assert.equal((await step("Continue",0)).count,1);
  assert.equal((await step("A side question",99)).count,1);
  assert.equal((await step("What about layout?",2)).next,topics[1]);
  assert.equal((await step("Continue",1)).next,undefined);
  const finale=load(x.id).messages.at(-1)!;
  assert.match(finale.text,/Congratulations! You’ve completed Dashboard/);
  assert.match(finale.text,/Dashboard boot, Routing, and Layout/);
  assert.match(finale.text,/another track/);
  const last=load(x.id).messages.filter(m=>m.role==="learner").at(-1)!;
  assert.equal((await step("Just a detour",99,last.id)).next,topics[1]);
  await step("Continue",1);
  await step("How does routing work?",1);
  assert.doesNotMatch(load(x.id).messages.at(-1)!.text,/Congratulations/);
  assert.equal(lessonProgress(l),undefined);
});

test("walkthrough streams pointers on the visible older flow and keeps its original stops", async () => {
  const {pointerTrack} = await import("../src/teacher-pointer");
  const x = await newLesson(f.input, "Explain", "codex", "Developer");
  const scene = validate(x, {...out, question:"", flow:[
    {owner:"API",name:"Handler",via:"start",action:"Accept",claim:0},
    {owner:"Jobs",name:"Queue",via:"queue",action:"Enqueue",claim:0},
  ]}, "explain").board!;
  addScene(x, scene);
  const newer = validate(x, {...out,question:"",scene:"graph",claims:[{...expected,node:"Handler"}]}, "explain").board!;
  addScene(x, newer);
  x.view = {scene:newer.id,step:newer.steps[0].id,pinned:true};
  save(x);
  const done = waitEvent(x.id, "completed");
  let preview: ReturnType<typeof publicState> | undefined;
  startTurn(x.id, "walk me through the diagram", "answer", {
    async *run({prompt,walkthrough,diagram,onDelta}) {
      assert.ok(walkthrough && !diagram);
      const data = JSON.parse(prompt);
      assert.equal(data.activeScene.scene,scene.id);
      assert.equal(data.walkthrough.stops[1].name,"Queue");
      const value: Output = {...out,question:"",learnerIntent:"direction",claims:[
        {...expected,text:"Start at the handler.",stop:0},
        {...expected,text:"Next, the handler enqueues the job.",stop:1},
      ]};
      onDelta!(JSON.stringify({learnerIntent:value.learnerIntent,assessments:[],claims:value.claims}));
      preview = publicState(load(x.id));
      yield {type:"completed",value};
    }
  },undefined,undefined,scene.id);
  await done;
  const saved = load(x.id);
  assert.deepEqual(saved.board,x.board);
  assert.deepEqual(preview?.board,x.board);
  for (const reply of [preview!.partial!,saved.messages.at(-1)!]) {
    assert.equal(reply.sceneId,scene.id);
    const track = pointerTrack(reply,scene,saved.evidence,x.target.head);
    assert.deepEqual([...track.values()].map(t=>t.flowIndex),[0,1]);
    assert.equal(pointerTrack(reply,newer,saved.evidence,x.target.head).size,0);
  }
});

test("graph questions reuse existing nodes while new subjects and redraws stay independent", async()=>{
  const {walkthroughScene,narration} = await import("../server/walkthrough");
  const {pointerTrack} = await import("../src/teacher-pointer");
  const x = clone();
  const graph = validate(x,{...out,scene:"graph",claims:[
    {...expected,node:"Handler"},
    {...expected,text:"The worker runs.",node:"Worker",evidence:[workerRef.id]},
  ],edges:[{from:0,to:1,label:"queues"}]},"explain").board!;
  x.board = [graph];
  for (const text of ["Explain this diagram","Talk me through it","How do I read the graph?","Walk me through this flow"]) {
    assert.equal(walkthroughScene(x,text)?.id,graph.id);
  }
  for (const text of ["Draw a new diagram","Expand this graph","Walk me through the deployment flow","Explain the flow of retries"]) {
    assert.equal(walkthroughScene(x,text),undefined);
  }
  const text = "Here we reach the worker.";
  const reply = {...narration(graph,{...out,claims:[
    {...expected,text,stop:1,evidence:[workerRef.id]},
    {...expected,text,stop:1},
    {...expected,text,stop:33},
  ]}),text,role:"teacher" as const,id:"turn",time:0,evidence:[workerRef.id]};
  assert.equal(reply.pointing.length,1);
  assert.equal(pointerTrack(reply,graph,x.evidence,x.target.head).get(0)?.stepId,graph.steps[1].id);
});

test("Explain keeps a check open until the learner demonstrates the topic", async()=>{
  const {lessonProgress}=await import("../shared/progress");
  const x=await newLesson({...f.input,baseRef:null},"Explain","codex","Developer");
  x.target.track={trackId:"application-shell",topics:["Dashboard boot","Routing","Layout"],repositoryId:"dashboard",paths:["src"],title:"Dashboard",description:"Boot and routes"};
  save(x);
  const [topic,second]=lessonProgress(x)!.topics;
  async function turn(text:string, quote:string|null, revises?:string) {
    const done=waitEvent(x.id,"completed");
    startTurn(x.id,text,"answer",{
      async *run({prompt}){
        const plan = JSON.parse(prompt).checklist;
        assert.equal(plan.next,topic);
        yield {type:"completed",value:{...out,flow:[],learnerIntent:"answer or question",
          coverage:[{topic,claim:0}], understanding:quote ? {topic,claim:0,learnerQuote:quote}:null}};
      }
    },revises);
    await done;
    return lessonProgress(load(x.id))!;
  }
  assert.deepEqual((await turn("Continue",null)).inProgress,[topic]);
  assert.equal((await turn("Continue","Continue")).count,0);
  assert.equal((await turn("I think the handler queues work",null)).count,0);
  assert.equal((await turn("yes","yes")).count,0);
  assert.equal((await turn("maybe later","invented quote")).count,0);
  const understood=await turn("It returns 202 after enqueue","returns 202 after enqueue");
  assert.equal(understood.count,1);
  assert.equal(understood.next,second);
  assert.equal(understood.focus,topic);
  const answer=load(x.id).messages.filter(m=>m.role==="learner").at(-1)!;
  assert.equal((await turn("I am unsure",null,answer.id)).count,0);
});

test("a saved deployment lesson with the last check unanswered stays on autoscaling", async()=>{
  const {lessonProgress}=await import("../shared/progress");
  const x=clone();
  x.target.mode="Explain";
  x.target.mergeBase=null;
  x.target.track={trackId:"deployment-model",topics:Array.from({length:8},(_,i)=>i===7?"Autoscaling":"Stage "+i),repositoryId:"demo-mono",paths:["src"],title:"Deployment",description:"Deployment"};
  x.messages=x.target.track.topics!.map(topic=>({
    id:topic,role:"teacher",text:"What happens next?",time:1,evidence:[ref.id],coveredTopics:[topic]
  }));
  const progress=lessonProgress(x)!;
  assert.equal(progress.covered.size,8);
  assert.equal(progress.next,"Autoscaling");
  assert.equal(progress.focus,"Autoscaling");
  assert.equal(progress.count,0);
  x.checks=false;
  assert.equal(lessonProgress(x)!.count,8);
  x.messages.push({...x.messages[0],id:"review",startedTopics:[progress.topics[2]]});
  assert.equal(lessonProgress(x)!.focus,progress.topics[2]);
  assert.equal(lessonProgress(x)!.next,undefined);
  x.messages.at(-1)!.superseded=true;
  assert.equal(lessonProgress(x)!.focus,"Autoscaling");
});
