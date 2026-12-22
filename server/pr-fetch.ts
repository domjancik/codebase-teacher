import { createHash } from "node:crypto";
import { command } from "./process";

export class FetchRequired extends Error {
  constructor(
    readonly approval: string,
    message: string,
  ) {
    super(message);
  }
}

// Only server-resolved object IDs may reach fetch. An empty refmap prevents
// configured tracking updates, even for checkouts with custom fetch refspecs.
async function fetchObjects(cwd: string, remote: string, ids: string[]) {
  if (!ids.length || ids.some((id) => !/^[0-9a-f]{40}$/.test(id)))
    throw Error("Invalid PR commit.");
  await command(
    "git",
    [
      "-C",
      cwd,
      "-c",
      "fetch.prune=false",
      "-c",
      "core.hooksPath=/dev/null",
      "fetch",
      "--no-prune",
      "--no-tags",
      "--no-write-fetch-head",
      "--no-recurse-submodules",
      "--no-auto-maintenance",
      "--refmap=",
      "--",
      remote,
      ...ids,
    ],
    { timeout: 90000 },
  );
}

export async function ensurePRCommits(
  cwd: string,
  remote: string,
  repo: string,
  number: string,
  base: string,
  head: string,
  approval?: string,
) {
  const ids = [...new Set([base, head])];
  if (!ids.every((id) => typeof id === "string" && /^[0-9a-f]{40}$/.test(id)))
    throw Error("GitHub did not return valid PR commits.");
  const result = await command(
    "git",
    ["-C", cwd, "cat-file", "--batch-check"],
    {
      input: ids.join("\n") + "\n",
      timeout: 10000,
    },
  );
  const present = new Set(
    result
      .split("\n")
      .filter((row) => row.includes(" commit "))
      .map((row) => row.split(" ")[0]),
  );
  const missing = ids.filter((id) => !present.has(id));
  if (!missing.length) return;
  const key = createHash("sha256")
    .update(JSON.stringify([cwd, remote, repo, number, base, head, missing]))
    .digest("hex");
  if (approval !== key)
    throw new FetchRequired(
      key,
      "Fetch missing commits for " +
        repo +
        " #" +
        number +
        "?\n\n" +
        missing.map((id) => id.slice(0, 12)).join(", ") +
        " from " +
        remote +
        " into " +
        cwd +
        "\n\nGit will download the required objects and history. Your branches and working files stay unchanged.",
    );
  try {
    await fetchObjects(cwd, remote, missing);
  } catch {
    throw Error(
      "Couldn’t fetch the PR commits. Check Git access to " +
        remote +
        " or supply explicit local refs.",
    );
  }
}
