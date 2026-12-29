import { attachCurriculum } from "./pack";
import type { Attempt } from "./memory";
import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { migrateLocal } from "./local-schema";
import {
  bindLocalTarget,
  requireOwner,
  practiceScope,
  type Principal,
} from "./identity";
import type {
  LessonStore,
  ProgressStore,
  AssetStore,
  PracticeChange,
} from "./storage";
import { hash } from "./git";
import type { Lesson } from "../shared/types";
import { isSavedRecap } from "./recap";

// Standalone has one owner per database and blob directory.
export function openLocalStore(data: string, expected?: Principal): {
  principal: Principal;
  lessons: LessonStore;
  progress: ProgressStore;
  assets: AssetStore;
  close(): void;
} {
  const file = path.join(data, "lessons.sqlite");
  const db = new DatabaseSync(file);
  chmodSync(file, 0o600);
  const principal = (() => {
    try {
      db.exec("PRAGMA busy_timeout=5000");
      const owner = migrateLocal(db, expected);
      db.exec("PRAGMA journal_mode=WAL");
      return owner;
    } catch (error) {
      db.close();
      throw error;
    }
  })();
  function attempts(scope: string): Attempt[] {
    return db
      .prepare(
        "SELECT entry FROM practice WHERE scope=? ORDER BY json_extract(entry,'$.at'),rowid",
      )
      .all(scope)
      .map((row) => JSON.parse(String(row.entry)));
  }
  function forget(scope: string, id: string) {
    db.prepare(
      "DELETE FROM practice WHERE scope=? AND json_extract(entry,'$.id')=?",
    ).run(scope, id);
  }
  function save(l: Lesson, change?: PracticeChange) {
    requireOwner(principal, l.target);
    if (l.configPin) requireOwner(principal, l.configPin);
    for (const pin of l.investigation?.pins ?? []) requireOwner(principal, pin);
    if (change && "scope" in change && change.scope !== practiceScope(l.target))
      throw Error("Practice does not belong to this lesson.");
    if (change) db.exec("BEGIN IMMEDIATE");
    try {
      if (change && "remove" in change)
        db.prepare("DELETE FROM practice WHERE answer=? AND scope=?").run(
          change.remove,
          practiceScope(l.target),
        );
      else if (change)
        db.prepare("INSERT OR REPLACE INTO practice VALUES(?,?,?)").run(
          change.attempt.answer,
          change.scope,
          JSON.stringify(change.attempt),
        );
      persist(l);
      if (change) db.exec("COMMIT");
    } catch (error) {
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
  function load(id: string): Lesson {
    const r = db.prepare("SELECT state FROM lessons WHERE id=?").get(id);
    if (!r) throw Error("Lesson not found.");
    const lesson: Lesson = JSON.parse(String(r.state));
    for (const target of [
      lesson.target,
      lesson.configPin,
      ...(lesson.investigation?.pins ?? []),
    ]) {
      if (!target) continue;
      if (target.actor === "local operator") bindLocalTarget(principal, target);
      requireOwner(principal, target);
    }
    attachCurriculum(lesson.target);
    return lesson;
  }
  function history() {
    return db
      .prepare(
        "SELECT id,json_extract(state,'$.target.repo') repo,json_extract(state,'$.target.head') head,json_extract(state,'$.target.mode') mode,json_extract(state,'$.target.track.title') trackTitle FROM lessons ORDER BY rowid DESC LIMIT 80",
      )
      .all() as ReturnType<LessonStore["history"]>;
  }
  function asset(key: unknown, manifest: unknown, render: () => Buffer) {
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
  function cachedBytes(k: string): Buffer | null {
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
  function beforeAnswer(l: Lesson, id: string) {
    requireOwner(principal, l.target);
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
  function restoreBeforeAnswer(l: Lesson, id: string) {
    requireOwner(principal, l.target);
    const row = db
      .prepare("SELECT state FROM answer_basis WHERE lesson=? AND answer=?")
      .get(l.id, id);
    if (!row) {
      l.model = null;
      return;
    }
    const { model, board, card, state, transfer } = JSON.parse(
      String(row.state),
    );
    l.model = model;
    l.board = board;
    // A revision rolls back generated feedback, never the learner's saved edits.
    // Keep versions monotonic even when restoring a much older answer basis.
    const version = l.card.version + 1;
    if (
      isSavedRecap(l.card) &&
      (!l.card.history ||
        l.card.history[0]?.version !== card.history?.[0]?.version)
    ) {
      l.card.checks = card.checks;
      delete l.card.suggestion;
    } else {
      l.card = card;
    }
    l.card.version = version;
    l.state = state;
    l.metrics.transfer = transfer;
  }

  return {
    principal,
    lessons: { save, load, history, beforeAnswer, restoreBeforeAnswer },
    progress: { attempts, forget },
    assets: { asset, cachedBytes },
    close: () => db.close(),
  };
}
