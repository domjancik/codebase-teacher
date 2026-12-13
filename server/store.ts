import { attachCurriculum } from "./pack";
import type { Attempt } from "./memory";
import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { data } from "./config";
import { hash } from "./git";
import type { Lesson } from "../shared/types";
import { isSavedRecap } from "./recap";
const file = path.join(data, "lessons.sqlite");
const db = new DatabaseSync(file);
chmodSync(file, 0o600);
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS lessons (id TEXT PRIMARY KEY, state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS assets (key TEXT PRIMARY KEY,digest TEXT NOT NULL,manifest TEXT NOT NULL)",
);
db.exec(`CREATE TABLE IF NOT EXISTS practice (
  answer TEXT PRIMARY KEY, scope TEXT NOT NULL, entry TEXT NOT NULL
); CREATE INDEX IF NOT EXISTS practice_scope ON practice(scope)`);
export function attempts(scope:string):Attempt[] {
  return db.prepare("SELECT entry FROM practice WHERE scope=? ORDER BY json_extract(entry,'$.at'),rowid")
    .all(scope).map(row=>JSON.parse(String(row.entry)));
}
export function forget(scope:string,id:string) {
  db.prepare("DELETE FROM practice WHERE scope=? AND json_extract(entry,'$.id')=?").run(scope,id);
}
export type PracticeChange = {remove:string} | {scope:string; attempt:Attempt};
export function save(l: Lesson, change?:PracticeChange) {
  if (change) db.exec("BEGIN IMMEDIATE");
  try {
    if (change && "remove" in change) db.prepare("DELETE FROM practice WHERE answer=?").run(change.remove);
    else if (change) db.prepare("INSERT OR REPLACE INTO practice VALUES(?,?,?)").run(
      change.attempt.answer,change.scope,JSON.stringify(change.attempt));
    persist(l);
    if (change) db.exec("COMMIT");
  } catch(error) {
    if (change) db.exec("ROLLBACK");
    throw error;
  }
}
function persist(l: Lesson) {
  db.prepare("INSERT OR REPLACE INTO lessons VALUES(?,?)").run(
    l.id,
    JSON.stringify(l),
  );
}
export function load(id: string): Lesson {
  const r = db.prepare("SELECT state FROM lessons WHERE id=?").get(id);
  if (!r) throw Error("Lesson not found.");
  const lesson: Lesson = JSON.parse(String(r.state));
  attachCurriculum(lesson.target);
  return lesson;
}
export function history() {
  return db
    .prepare(
      "SELECT id,json_extract(state,'$.target.repo') repo,json_extract(state,'$.target.head') head,json_extract(state,'$.target.mode') mode,json_extract(state,'$.target.track.title') trackTitle FROM lessons ORDER BY rowid DESC LIMIT 80",
    )
    .all();
}
export function asset(key: unknown, manifest: unknown, render: () => Buffer) {
  const k = hash(JSON.stringify(key)),
    r = db.prepare("SELECT digest FROM assets WHERE key=?").get(k);
  if (r) {
    const f = path.join(data, "blobs", String(r.digest));
    if (existsSync(f)) {
      const bytes = readFileSync(f);
      if (hash(bytes) === r.digest) {
        db.prepare("UPDATE assets SET manifest=? WHERE key=?").run(
          JSON.stringify(manifest),
          k,
        );
        return { bytes, hit: true };
      }
    }
  }
  const bytes = render(),
    digest = hash(bytes);
  writeFileSync(path.join(data, "blobs", digest), bytes, { mode: 0o600 });
  db.prepare("INSERT OR REPLACE INTO assets VALUES(?,?,?)").run(
    k,
    digest,
    JSON.stringify(manifest),
  );
  return { bytes, hit: false };
}
export function cachedBytes(k: string): Buffer | null {
  const r = db
    .prepare("SELECT digest FROM assets WHERE key=?")
    .get(hash(JSON.stringify(k)));
  if (!r) return null;
  try {
    const bytes = readFileSync(path.join(data, "blobs", String(r.digest)));
    return hash(bytes) === r.digest ? bytes : null;
  } catch {
    return null;
  }
}
db.exec(
  "CREATE TABLE IF NOT EXISTS answer_basis (lesson TEXT PRIMARY KEY, answer TEXT NOT NULL, state TEXT NOT NULL)",
);
export function beforeAnswer(l: Lesson, id: string) {
  const basis = {
    model: l.model,
    board: l.board,
    card: l.card,
    state: l.state,
    transfer: l.metrics.transfer,
  };
  db.prepare("INSERT OR REPLACE INTO answer_basis VALUES(?,?,?)").run(
    l.id,
    id,
    JSON.stringify(basis),
  );
}
export function restoreBeforeAnswer(l: Lesson, id: string) {
  const row = db
    .prepare("SELECT state FROM answer_basis WHERE lesson=? AND answer=?")
    .get(l.id, id);
  if (!row) {
    l.model = null;
    return;
  }
  const { model, board, card, state, transfer } = JSON.parse(String(row.state));
  l.model = model;
  l.board = board;
  // A revision rolls back generated feedback, never the learner's saved edits.
  // Keep versions monotonic even when restoring a much older answer basis.
  const version = l.card.version + 1;
  if (isSavedRecap(l.card) && (!l.card.history || l.card.history[0]?.version !== card.history?.[0]?.version)) {
    l.card.checks = card.checks;
    delete l.card.suggestion;
  } else {
    l.card = card;
  }
  l.card.version = version;
  l.state = state;
  l.metrics.transfer = transfer;
}
