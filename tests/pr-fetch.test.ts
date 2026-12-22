import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";

const scratch = mkdtempSync(path.join(tmpdir(), "pr-fetch-"));
process.env.TEACHER_DATA_DIR = scratch;
const { ensurePRCommits, FetchRequired } = await import("../server/pr-fetch");
const { pin } = await import("../server/git");

test("a PR fetch requires matching consent and leaves checkout, index, branches and FETCH_HEAD intact", async (t) => {
  const source = fixture(),
    local = fixture();
  t.after(() =>
    [source.dir, local.dir, scratch].forEach((dir) =>
      rmSync(dir, { recursive: true, force: true }),
    ),
  );
  source.git("commit", "--allow-empty", "-qm", "New base");
  const base = source.git("rev-parse", "HEAD");
  source.git("commit", "--allow-empty", "-qm", "New tip");
  const tip = source.git("rev-parse", "HEAD");
  source.git("tag", "release");
  local.git("remote", "add", "test", source.dir);
  writeFileSync(path.join(local.dir, ".git/FETCH_HEAD"), "unchanged");
  writeFileSync(path.join(local.dir, "src/handler.ts"), "staged");
  local.git("add", "src/handler.ts");
  writeFileSync(path.join(local.dir, "src/handler.ts"), "unstaged");
  const state = () => [
    local.git("show-ref"),
    local.git("status", "--porcelain"),
    local.git("diff"),
    local.git("diff", "--cached"),
    readFileSync(path.join(local.dir, ".git/FETCH_HEAD"), "utf8"),
  ];
  const before = state();
  const input = { ...local.input, pr: 17, baseRef: null, headRef: null };
  const lookup = async () => ({
    base: {
      sha: base,
      repo: { html_url: "https://github.com/fixture/dispatch" },
    },
    head: { sha: tip, repo: null },
  });
  await assert.rejects(pin(input, "Explain", "Dev", lookup), FetchRequired);
  const check = (approval?: string, head = tip) =>
    ensurePRCommits(
      local.dir,
      "test",
      "github.com/fixture/dispatch",
      "17",
      base,
      head,
      approval,
    );
  let approval = "";
  await assert.rejects(check(), (e) => {
    assert.ok(e instanceof FetchRequired);
    approval = e.approval;
    assert.ok(e.message.includes(tip.slice(0, 12)));
    return true;
  });
  await assert.rejects(check(approval, local.head), FetchRequired);
  assert.equal(
    local.git("cat-file", "--batch-check", "--batch-all-objects").includes(tip),
    false,
  );
  await check(approval);
  assert.deepEqual(state(), before);
  const pinned = await pin(input, "Explain", "Dev", lookup);
  assert.equal(pinned.head, tip);
  assert.equal(pinned.mergeBase, base);
  await assert.rejects(check(approval, "HEAD"), /valid PR commits/);
});
