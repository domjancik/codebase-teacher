import { createHash } from "node:crypto";
import type { LessonTarget } from "../shared/types";

export type Principal = Readonly<{ workspaceId: string; userId: string }>;

function digest(parts: unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function ownerId(p: Principal) {
  return digest([p.workspaceId, p.userId]);
}

// A local remote name is a continuity hint. Access still requires a readable pin.
export function localRepositoryId(t: LessonTarget) {
  return t.url
    ? digest(["remote", t.repo])
    : digest(["checkout", t.checkout, t.repo]);
}

export function bindLocalTarget(p: Principal, t: LessonTarget) {
  t.actor = ownerId(p);
  t.repositoryId = localRepositoryId(t);
  return t;
}

export function requireOwner(p: Principal, t: LessonTarget) {
  if (t.actor !== ownerId(p)) throw Error("Lesson not found.");
}

export function practiceScope(t: LessonTarget) {
  return digest([
    "practice-v1",
    ...(t.track?.packId ? [t.track.packId] : []),
    t.actor,
    t.repositoryId ?? localRepositoryId(t),
    t.track?.trackId,
    t.pr,
    t.mergeBase,
  ]);
}

export function legacyScope(t: LessonTarget) {
  return digest([
    t.actor,
    t.checkout,
    t.repo,
    t.track?.trackId,
    t.pr,
    t.mergeBase,
  ]);
}
