import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parsePack } from "./pack-schema";
import type { LessonTarget, TrackSelection } from "../shared/types";

const installed = fileURLToPath(
  new URL("../teacher.pack.local.json", import.meta.url),
);
const file =
  process.env.TEACHER_PACK ?? (existsSync(installed) ? installed : "");
export const pack = file
  ? parsePack(JSON.parse(readFileSync(file, "utf8")))
  : undefined;
export const repositories = pack?.repositories ?? [];
export const remote = (r: { owner: string; id: string }) =>
  "github.com/" + r.owner + "/" + r.id;
const deployment = pack?.deployment;
const configRepo = repositories.find((r) => r.id === deployment?.repository);
export const deploymentRepo = configRepo && remote(configRepo);
export const deploymentSources = repositories
  .filter((r) => deployment?.sources.includes(r.id))
  .map(remote);
export const links = {
  ...pack?.links,
  ...Object.fromEntries(repositories.map((r) => [r.id, r.owner])),
};

export function course(
  key?: TrackSelection & { pack?: { id: string; version: string } },
) {
  if (
    key?.pack &&
    (key.pack.id !== pack?.id || key.pack.version !== pack.version)
  )
    return;
  return repositories
    .find((r) => r.id === key?.repositoryId)
    ?.tracks.find((t) => t.id === key?.trackId);
}

// Freeze curriculum and pack identity on first use of a legacy lesson.
// The original stable repository and track IDs still key learner memory.
export function attachCurriculum(target: LessonTarget) {
  target.deploymentExamples =
    deploymentSources.includes(target.repo) || undefined;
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
