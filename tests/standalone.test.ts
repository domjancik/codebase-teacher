import { test, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fixture } from "./fixture";
import { migrateLocal } from "../server/local-schema";
import { ownerId, practiceScope } from "../server/identity";
import type { Lesson } from "../shared/types";

const dir = mkdtempSync(path.join(tmpdir(), "standalone-"));
process.env.TEACHER_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const { openLocalStore } = await import("../server/sqlite-store");
const { localRepositories, verifyLessonSources } = await import(
  "../server/repositories"
);

test("v0 preserves lesson JSON, links, answer basis, assets and ordered practice across restarts", () => {
  const root = path.join(dir, "db");
  mkdirSync(path.join(root, "blobs"), { recursive: true });
  const file = path.join(root, "lessons.sqlite");
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE lessons(id TEXT PRIMARY KEY,state TEXT NOT NULL);
    CREATE TABLE practice(answer TEXT PRIMARY KEY,scope TEXT NOT NULL,entry TEXT NOT NULL);
    CREATE TABLE answer_basis(lesson TEXT PRIMARY KEY,answer TEXT NOT NULL,state TEXT NOT NULL);
    CREATE TABLE assets(key TEXT PRIMARY KEY,digest TEXT NOT NULL,manifest TEXT NOT NULL);
    INSERT INTO answer_basis VALUES('lesson','answer','{}');
    INSERT INTO assets VALUES('key','digest','{}');
  `);
  const target = {
    actor: "local operator",
    checkout: "/old/path",
    repo: "example.org/team/demo",
    url: "https://example.org/team/demo",
    pr: null,
    mergeBase: null,
  };
  const json = JSON.stringify({
    id: "lesson",
    target,
    messages: [{ text: "my notes" }],
    investigation: { pins: [target] },
  });
  db.prepare("INSERT INTO lessons VALUES(?,?)").run("lesson", json);
  const old = createHash("sha256")
    .update(
      JSON.stringify([
        target.actor,
        target.checkout,
        target.repo,
        null,
        null,
        null,
      ]),
    )
    .digest("hex");
  for (const at of [30, 10])
    db.prepare("INSERT INTO practice VALUES(?,?,?)").run(
      String(at),
      old,
      JSON.stringify({ at }),
    );
  db.close();
  const first = openLocalStore(root);
  assert.ok(Object.isFrozen(first.principal));
  first.close();
  const again = openLocalStore(root);
  assert.deepEqual(first.principal, again.principal);
  const l = again.lessons.load("lesson");
  assert.equal(l.target.actor, ownerId(again.principal));
  assert.equal(l.investigation!.pins[0].actor, l.target.actor);
  assert.equal(l.messages[0].text, "my notes");
  assert.deepEqual(
    again.progress.attempts(practiceScope(l.target)).map((a) => a.at),
    [10, 30],
  );
  l.target.actor = "someone else";
  assert.throws(() => again.lessons.save(l), /not found/);
  again.close();
  const check = new DatabaseSync(file);
  assert.equal(check.prepare("select state from lessons").get()?.state, json);
  assert.equal(
    check.prepare("select answer from answer_basis").get()?.answer,
    "answer",
  );
  assert.equal(
    check.prepare("select digest from assets").get()?.digest,
    "digest",
  );
  check.close();
});

test("unrecognized ownership rolls back the upgrade and future schemas are refused", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE lessons(id TEXT PRIMARY KEY,state TEXT);
    INSERT INTO lessons VALUES('a','{"target":{"actor":"unknown"}}')`);
  assert.throws(() => migrateLocal(db), /ownership/);
  assert.equal(db.prepare("pragma user_version").get()?.user_version, 0);
  assert.equal(
    db
      .prepare("select name from sqlite_master where name='local_profile'")
      .get(),
    undefined,
  );
  db.exec("pragma user_version=42");
  assert.throws(() => migrateLocal(db), /Unsupported/);
  assert.equal(db.prepare("pragma user_version").get()?.user_version, 42);
  db.close();
});

test("repository continuity, owner isolation and closed dependency grants", async (t) => {
  const a = fixture(),
    b = fixture();
  t.after(() =>
    [a, b].forEach((f) => rmSync(f.dir, { recursive: true, force: true })),
  );
  const p = { userId: "one", workspaceId: "workspace" };
  const source = localRepositories(p);
  const pin = (repo: typeof a) =>
    source.pin({ ...repo.input, baseRef: null }, "Explain", "Developer");
  const target = await pin(a),
    other = await pin(b);
  assert.equal(practiceScope(target), practiceScope(other));
  for (const foreign of [
    { ...p, userId: "two" },
    { ...p, workspaceId: "two" },
  ]) {
    const reader = localRepositories(foreign);
    await assert.rejects(reader.evidence(target), /not found/);
    await assert.rejects(reader.verifyAccess(target), /not found/);
    assert.notEqual(
      practiceScope({ ...target, actor: ownerId(foreign) }),
      practiceScope(target),
    );
  }
  a.git("remote", "remove", "origin");
  b.git("remote", "remove", "origin");
  const local = await pin(a),
    peer = await pin(b);
  assert.notEqual(practiceScope(local), practiceScope(peer));
  const lesson = {
    target,
    investigation: { open: false, pins: [target, peer] },
    configPin: local,
  } as Lesson;
  const restricted = {
    ...source,
    async authorize(pins: readonly (typeof target)[]) {
      assert.ok(pins.includes(local));
      if (pins.includes(peer)) throw Error("revoked");
    },
  };
  await assert.rejects(
    verifyLessonSources(restricted, lesson, false),
    /revoked/,
  );
  rmSync(b.dir, { recursive: true, force: true });
  await verifyLessonSources(source, lesson, false);
  await assert.rejects(verifyLessonSources(source, lesson, true));
});
