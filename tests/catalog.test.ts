import "./use-example";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";

test("Sample catalog and scoped lessons use the checkout identity and pinned tree", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "teacher-catalog-")),
    f = fixture();
  process.env.TEACHER_DATA_DIR = path.join(directory, "data");
  process.env.TEACHER_CONFIG = path.join(directory, "config.json");
  const { catalog } = await import("../server/catalog");
  const { newLesson, exportCard } = await import("../server/lesson");
  const { history, load } = await import("../server/store");
  const { evidence } = await import("../server/git");
  try {
    symlinkSync(f.dir, path.join(directory, "demo-mono"));
    const course = { repositoryId: "demo-mono", trackId: "billing" };
    assert.deepEqual((await catalog(directory)).repositories, []);
    await assert.rejects(
      newLesson(f.input, "Explain", "codex", "Developer", course),
      /belongs to/,
    );
    f.git(
      "remote",
      "set-url",
      "origin",
      "git@github.com:Sample-org/demo-mono.git",
    );
    await assert.rejects(
      newLesson(f.input, "Explain", "codex", "Developer", course),
      /no readable sources/,
    );
    const files = [
      "modules/billing/src/routes/charge.ts",
      "modules/billing/src/services/charge.ts",
      "modules/billing/src/db/charge.ts",
      "modules/billing/src/db-old/unrelated.ts",
    ];
    for (const file of files) {
      const absolute = path.join(f.dir, file);
      mkdirSync(path.dirname(absolute), { recursive: true });
      writeFileSync(absolute, "export const readCharge = () => 1;\n");
    }
    f.git("add", ".");
    f.git("commit", "-qm", "Synthetic scoped workspace");
    const base = f.git("rev-parse", "HEAD");
    f.git("rm", "src/worker.ts");
    f.git("rm", files[2]);
    f.git("commit", "-qm", "Drop a scoped and unscoped file");
    writeFileSync(path.join(f.dir, files[0]), "worktree-only content");
    const { repositories } = await catalog(directory);
    assert.deepEqual(
      repositories.map((r) => r.id),
      ["demo-mono"],
    );
    assert.deepEqual(
      repositories[0].tracks.map((t) => t.id),
      ["billing"],
    );
    const { pullSuggestions } = await import("../server/pull-requests");
    const row = {
      number: 17, title: "Drop files", author: {login:"alice"}, isDraft:false,
      changedFiles:2, updatedAt:"2026-02-03", mergedAt:"2026-02-01",
      baseRefOid:base, headRefOid:f.git("rev-parse","HEAD"),
    };
    const missing = "a".repeat(40);
    const suggestions = await pullSuggestions(f.dir,"merged",async (repo,state)=>{
      assert.equal(repo,"sample-org/demo-mono");
      assert.equal(state,"merged");
      return JSON.stringify([row,{...row,number:18,headRefOid:missing,mergedAt:"2026-02-02"}]);
    });
    assert.deepEqual(suggestions.map(p=>[p.number,p.missing]),[[18,[missing]],[17,[]]]);
    const pr = await newLesson({...f.input,baseRef:base,pr:suggestions[1].url},"Explain","codex","Developer");
    const {lessonProgress} = await import("../shared/progress");
    assert.equal(pr.target.track?.title,"PR #17");
    assert.deepEqual(pr.target.track?.paths,[]);
    assert.equal(lessonProgress(pr)?.next,"Scope of the change");
    assert.ok(pr.evidence.some(e=>e.path==="src/worker.ts"));
    const lesson = await newLesson(
      { ...f.input, baseRef: base },
      "Teach-back",
      "codex",
      "Developer",
      course,
    );
    assert.match(lesson.messages[0].text, /Billing routes and storage/);
    assert.equal(load(lesson.id).target.track?.trackId, "billing");
    assert.equal(history()[0].trackTitle, "Billing routes and storage");
    assert.equal((await exportCard(lesson)).learningTrack?.trackId, "billing");
    for (const refs of [
      lesson.evidence,
      await evidence(lesson.target, "src/worker.ts readCharge"),
    ]) {
      assert.deepEqual(
        [...new Set(refs.map((e) => e.path))].sort(),
        files.slice(0, 3).sort(),
      );
      assert.ok(refs.every((e) => !e.text.includes("worktree-only")));
      assert.equal(refs.find((e) => e.path === files[2])?.anchorRevision, base);
    }
    await assert.rejects(
      newLesson(f.input, "Explain", "codex", "Developer", {
        ...course,
        trackId: "unknown",
      }),
      /Unknown/,
    );
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
    rmSync(directory, { recursive: true, force: true });
  }
});
