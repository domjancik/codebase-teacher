import { realpath } from "node:fs/promises";
import path from "node:path";
import { config, root } from "./config";
import { git, remoteId } from "./git";
import type {
  CatalogRepository,
  LessonTarget,
  TrackSelection,
} from "../shared/types";

import { pack, packs, packFor, remote } from "./pack";
import { runtime } from "./local-runtime";
import type { Pack } from "./pack-schema";

async function matches(checkout: string, repo: Pack["repositories"][number]) {
  const names = (await git(checkout, "remote"))
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const ids = await Promise.all(
    names.map(async (n) =>
      remoteId(await git(checkout, "remote", "get-url", n)),
    ),
  );
  return ids.includes("github.com/" + repo.owner + "/" + repo.id);
}

// Only named catalog checkouts are eligible. A matching Git remote is
// sufficient even if this checkout currently has no selectable tracks.
export async function investigationPeers(
  names: string[],
  primary: LessonTarget,
) {
  const directory =
    process.env.TEACHER_CHECKOUT_ROOT ?? path.resolve(root, "..");
  const found = [];
  for (const repo of packFor(primary)?.repositories ?? []) {
    const resolve = runtime().checkout;
    const approved = resolve?.(remote(repo));
    if (resolve && !approved) continue;
    if (
      !names.includes(repo.id) ||
      primary.repo.endsWith("/" + repo.id) ||
      primary.track?.repositoryId === repo.id
    )
      continue;
    try {
      const checkout = await realpath(approved ?? path.join(directory, repo.id));
      if (checkout !== primary.checkout && (await matches(checkout, repo)))
        found.push({
          checkout,
          repo: "github.com/" + repo.owner + "/" + repo.id,
        });
    } catch {
      /* A missing checkout is reported as a coverage gap. */
    }
  }
  return found;
}

export const investigationNames = [...new Set([...packs.values()].flatMap(p=>p.repositories.map(r=>r.id)))];

export async function catalog(
  directory = process.env.TEACHER_CHECKOUT_ROOT ?? path.resolve(root, ".."),
  selected = pack,
): Promise<{ repositories: CatalogRepository[] }> {
  const repositories = selected?.repositories ?? [];
  const available = await Promise.all(
    repositories.map(async (repo) => {
      const resolve = runtime().checkout;
      const approved = resolve?.(remote(repo));
      if (resolve && !approved) return null;
      const candidates = [approved ?? path.join(directory, repo.id)];
      if (!resolve && config.target.checkoutPath)
        candidates.unshift(config.target.checkoutPath);
      for (const candidate of candidates) {
        try {
          const checkout = await realpath(candidate);
          if (!(await matches(checkout, repo))) continue;
          const paths = [...new Set(repo.tracks.flatMap((t) => t.paths))];
          const found = new Set(
            (
              await git(
                checkout,
                "ls-tree",
                "-z",
                "--name-only",
                "HEAD",
                "--",
                ...paths,
              )
            ).split("\0"),
          );
          const tracks = repo.tracks.filter((t) =>
            t.source === "pinned-guides"
              ? found.has(t.paths[0])
              : t.paths.some((p) => found.has(p)),
          );
          if (tracks.length)
            return {
              id: repo.id,
              name: repo.name,
              system: repo.system,
              checkoutPath: checkout,
              tracks: tracks.map(
                ({ id, title, description, paths, source, sources }) => ({
                  id,
                  title,
                  description,
                  paths,
                  ...(source && { source }),
                  ...(sources && !resolve && {sources}),
                }),
              ),
            };
        } catch {
          /* Unavailable checkouts stay accessible through the custom target form. */
        }
      }
      return null;
    }),
  );
  return {
    repositories: available.filter((r): r is CatalogRepository => r !== null),
  };
}

export async function applyTrack(
  target: LessonTarget,
  selection: TrackSelection,
) {
  const selected = selection.packId ? packs.get(selection.packId) : pack;
  const repo = selected?.repositories.find((r) => r.id === selection.repositoryId);
  const chosen = repo?.tracks.find((t) => t.id === selection.trackId);
  if (!repo || !chosen) throw Error("Unknown repository or learning track.");
  const sources = chosen.sources ?? (runtime().checkout ? {
    schemaVersion: 1 as const, investigate:[{repository:repo.id,paths:chosen.paths}],
  } : undefined);
  if ((sources && target.repo !== remote(repo)) || !(await matches(target.checkout, repo)))
    throw Error(
      "This learning track belongs to the " + repo.name + " repository.",
    );
  target.track = {
    repositoryId: repo.id,
    trackId: chosen.id,
    title: chosen.title,
    description: chosen.description,
    paths: chosen.paths,
    ...(chosen.source && { source: chosen.source }),
    ...(sources && {sources}),
    ...(selected && {
      ...(selected !== pack && {packId:selected.id}),
      pack: { id: selected.id, version: selected.version },
      topics: chosen.topics,
      summary: chosen.summary,
    }),
  };
}
