import "./use-example";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";
import { foundations } from "../server/foundations";

test("order overview teaches shared stages and follows a requested provider at the pin", async (t) => {
  const repo = fixture();
  const temp = mkdtempSync(path.join(tmpdir(), "teacher-course-"));
  t.after(() => {
    for (const dir of [temp, repo.dir])
      rmSync(dir, { recursive: true, force: true });
  });
  process.env.TEACHER_DATA_DIR = temp;
  process.env.TEACHER_CONFIG = path.join(temp, "config.json");
  const { newLesson, startTurn, events, question } = await import(
    "../server/lesson"
  );
  const { save } = await import("../server/store");
  const { evidence } = await import("../server/git");
  const selection = { repositoryId: "demo-mono", trackId: "order-lifecycle" };
  const stages = foundations(selection.repositoryId, selection.trackId);
  const put = (file: string, text: string) => {
    const name = path.join(repo.dir, file);
    mkdirSync(path.dirname(name), { recursive: true });
    writeFileSync(name, text);
  };
  repo.git(
    "remote",
    "set-url",
    "origin",
    "git@github.com:Sample-org/demo-mono.git",
  );
  const root = "modules/orders/src/";
  const adapter =
    root + "core/adapters/outbound/providers/pixie/PixieWebhookAdapter.ts";
  put(adapter, "export class PixieWebhookAdapter {}");
  for (let i = 0; i < 15; i++)
    put(
      root + "ingestion-service/__tests__/pixieWebhook" + i + ".test.ts",
      "test('pixie');",
    );
  for (const [file, ...markers] of stages)
    put(file, markers.map((m) => "// padding\n".repeat(80) + m).join("\n"));
  repo.git("add", ".");
  repo.git("commit", "-qm", "Add shared steps and examples");
  const base = repo.git("rev-parse", "HEAD");
  const input = { ...repo.input, baseRef: null, headRef: "HEAD" };
  const lesson = await newLesson(
    input,
    "Teach-back",
    "codex",
    "Developer",
    selection,
  );
  assert.match(question(lesson), /goal/);
  for (const [file, ...markers] of stages)
    for (const m of markers)
      assert.ok(
        lesson.evidence.some((e) => e.path === file && e.text.includes(m)),
        m,
      );
  assert.ok(
    lesson.evidence.every(
      (e) => e.kind === "code" && !e.path.includes("pixie"),
    ),
  );
  const general = await evidence(lesson.target, "How do webhooks work?");
  assert.ok(!general.some((e) => e.path.includes("/providers/") || e.kind === "test"));
  put(adapter, "export class NewVersion {}");
  repo.git("add", ".");
  repo.git("commit", "-qm", "Change provider");
  lesson.model = {
    steps: [],
    goal: "orders",
    owners: [],
    invariants: [],
    unknowns: [],
  };
  save(lesson);
  const prompt = await new Promise<string>((resolve, reject) => {
    events.on(lesson.id, (e) => {
      if (e.type === "failed") reject(Error("Turn failed"));
    });
    startTurn(lesson.id, "How does Pixie handle webhooks?", "answer", {
      async *run({ prompt }) {
        resolve(prompt);
        yield { type: "failed", reason: "End of prompt probe" };
      },
    });
  });
  const data = JSON.parse(prompt);
  assert.equal(data.progression.length, 5);
  assert.match(
    data.evidence.find((e: { path: string }) => e.path === adapter).text,
    /PixieWebhookAdapter/,
  );
  const comparison = await newLesson(
    { ...input, baseRef: base },
    "Explain",
    "codex",
    "Developer",
    selection,
  );
  assert.equal(comparison.evidence[0].kind, "diff");
  assert.equal(comparison.evidence[0].path, adapter);
});
