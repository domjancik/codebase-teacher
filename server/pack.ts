import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parsePack, type Pack } from "./pack-schema";
import type { LessonTarget, TrackSelection } from "../shared/types";

const installed = fileURLToPath(
  new URL("../teacher.pack.local.json", import.meta.url),
);
const file =
  process.env.TEACHER_PACK ?? (existsSync(installed) ? installed : "");
export function loadPacks(files: string[]) {
  const registry = new Map<string, Pack>();
  for (const filename of files) {
    const value = parsePack(JSON.parse(readFileSync(filename, "utf8")));
    if (registry.has(value.id))
      throw Error("Duplicate knowledge pack " + value.id);
    registry.set(value.id, value);
  }
  return registry;
}
const extra: unknown = JSON.parse(process.env.TEACHER_PACKS || "[]");
if (!Array.isArray(extra) || extra.some((p) => typeof p !== "string" || !p))
  throw Error("TEACHER_PACKS must be a JSON array of file paths.");
export const packs = loadPacks([...(file ? [file] : []), ...extra]);
export const pack = packs.values().next().value;
export function packFor(target: LessonTarget) {
  const snapshot = target.track?.pack ?? target.knowledgePack;
  if (!snapshot) return pack;
  const found = packs.get(snapshot.id);
  return found?.version === snapshot.version ? found : undefined;
}
const repositories = pack?.repositories ?? [];
export const remote = (r: { owner: string; id: string }) =>
  "github.com/" + r.owner + "/" + r.id;
export function deploymentRepo(p?: Pack) {
  const repo = p?.repositories.find((r) => r.id === p.deployment?.repository);
  return repo && remote(repo);
}
export function linksFor(value: Pack) {
  return {
    ...value.links,
    ...Object.fromEntries(value.repositories.map((r) => [r.id, r.owner])),
  };
}
export const links = pack ? linksFor(pack) : {};

export function course(
  key?: TrackSelection & { pack?: { id: string; version: string } },
) {
  const selected = key?.pack ? packs.get(key.pack.id) : pack;
  if (!selected || (key?.pack && key.pack.version !== selected.version)) return;
  return selected.repositories
    .find((r) => r.id === key?.repositoryId)
    ?.tracks.find((t) => t.id === key?.trackId);
}

// Freeze curriculum and pack identity on first use of a legacy lesson.
// The original stable repository and track IDs still key learner memory.
export function attachCurriculum(target: LessonTarget) {
  const selected = packFor(target);
  target.deploymentExamples =
    (!target.track?.sources &&
      selected?.repositories.some(
        (r) =>
          remote(r) === target.repo &&
          selected.deployment?.sources.includes(r.id),
      )) ||
    undefined;
  const t = target.track;
  if (
    !pack ||
    !t ||
    t.pack ||
    !repositories.some(
      (r) => r.id === t.repositoryId && remote(r) === target.repo,
    )
  )
    return;
  const c = course(t);
  if (c)
    Object.assign(t, {
      pack: { id: pack.id, version: pack.version },
      topics: c.topics,
      summary: c.summary,
    });
}
