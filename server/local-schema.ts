import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { LessonTarget } from "../shared/types";
import {
  ownerId, bindLocalTarget,
  legacyScope,
  practiceScope,
  type Principal,
} from "./identity";

function profile(db: DatabaseSync): Principal {
  const row = db
    .prepare("SELECT workspace, learner FROM local_profile WHERE singleton=1")
    .get();
  if (
    typeof row?.workspace !== "string" ||
    !row.workspace ||
    typeof row.learner !== "string" ||
    !row.learner
  )
    throw Error("Missing local profile. Restore the local database backup.");
  return Object.freeze({ workspaceId: row.workspace, userId: row.learner });
}

function upgrade(db: DatabaseSync, expected?: Principal) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lessons (id TEXT PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS assets (key TEXT PRIMARY KEY,digest TEXT NOT NULL,manifest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS practice (answer TEXT PRIMARY KEY, scope TEXT NOT NULL, entry TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS practice_scope ON practice(scope);
    CREATE TABLE IF NOT EXISTS answer_basis (lesson TEXT PRIMARY KEY, answer TEXT NOT NULL, state TEXT NOT NULL);
    CREATE TABLE local_profile (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), workspace TEXT NOT NULL, learner TEXT NOT NULL
    );
  `);
  db.prepare("INSERT INTO local_profile VALUES(1,?,?)").run(
    expected?.workspaceId ?? randomUUID(),
    expected?.userId ?? randomUUID(),
  );
  const p = profile(db);
  // Re-key only recognized practice rows. Preserve original lesson and answer JSON.
  const move = db.prepare("UPDATE practice SET scope=? WHERE scope=?");
  for (const row of db
    .prepare("SELECT json_extract(state,'$.target') AS target FROM lessons")
    .iterate()) {
    const target: LessonTarget = JSON.parse(String(row.target));
    if (target?.actor !== "local operator" || !target.checkout || !target.repo)
      throw Error("Cannot establish ownership of a legacy lesson.");
    const old = legacyScope(target);
    move.run(practiceScope(bindLocalTarget(p, target)), old);
  }
  db.exec("PRAGMA user_version=1");
}

export function migrateLocal(db: DatabaseSync, expected?: Principal): Principal {
  db.exec("BEGIN IMMEDIATE");
  try {
    const version = db.prepare("PRAGMA user_version").get()!.user_version;
    if (version === 0) upgrade(db, expected);
    else if (version !== 1)
      throw Error("Unsupported local database version " + version);
    const principal = profile(db);
    if (expected && ownerId(expected) !== ownerId(principal))
      throw Error("Profile ownership mismatch.");
    db.exec("COMMIT");
    return principal;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
