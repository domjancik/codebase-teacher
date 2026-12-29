import { ensurePRCommits } from "./pr-fetch";
import { course as courseFor, packFor, remote } from "./pack";
import { foundations } from "./foundations";
import { realpath, access } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { gitSourceKind } from "../shared/evidence";
import { command, commandBytes } from "./process";
import type {
  EvidenceRef,
  LessonTarget,
  Mode,
  TargetInput,
} from "../shared/types";
export const hash = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
const hex = /^[a-f0-9]{40,64}$/;
const gitArgs = (cwd: string, ...args: string[]) => [
  "--no-pager", "--no-optional-locks", "--literal-pathspecs",
  "-c", "core.fsmonitor=false", "-C", cwd, ...args,
];
function runGit(cwd: string, args: string[], signal?: AbortSignal) {
  return command("git", gitArgs(cwd, ...args), {
    signal, timeout: 12000, limit: args[0] === "ls-tree" ? 32_000_000 : 2_000_000,
  });
}
export const git = (cwd: string, ...args: string[]) => runGit(cwd, args);
export function remoteId(s: string) {
  const clean = s.trim().replace(/^([^@/]+)@([^:]+):/, "ssh://$1@$2/");
  try {
    const u = new URL(clean);
    if (!["ssh:", "https:", "http:", "git:"].includes(u.protocol)) return null;
    return (
      u.hostname.toLowerCase() +
      "/" +
      u.pathname.replace(/^\/|\.git\/?$|\/$/g, "").toLowerCase()
    );
  } catch {
    return null;
  }
}
async function commit(cwd: string, ref: string, signal?: AbortSignal) {
  if (ref.startsWith("-") || /[\0\r\n]/.test(ref))
    throw Error("Invalid Git ref.");
  try {
    const sha = (
      await runGit(cwd, [
        "rev-parse",
        "--verify",
        "--end-of-options",
        ref + "^{commit}",
      ], signal)
    ).trim();
    if (hex.test(sha)) return sha;
  } catch { signal?.throwIfAborted(); }
  throw Error(
    "Missing commit " + ref + ". Fetch it yourself or choose a local ref.",
  );
}
export async function pin(
  input: TargetInput,
  mode: Mode,
  audience: string,
  lookup = async (repo: string, num: string) =>
    JSON.parse(
      await command(
        "gh",
        [
          "api",
          "--hostname",
          repo.split("/")[0],
          "repos/" + repo.split("/").slice(1).join("/") + "/pulls/" + num,
        ],
        { timeout: 20000 },
      ),
    ),
  fetchApproval?: string,
): Promise<LessonTarget> {
  if (!input.checkoutPath) throw Error("Choose a local Git checkout.");
  let cwd: string;
  try {
    cwd = await realpath(input.checkoutPath.replace(/^~(?=\/|$)/, homedir()));
    cwd = await realpath(
      (await git(cwd, "rev-parse", "--show-toplevel")).trim(),
    );
  } catch {
    throw Error("Choose an accessible Git working tree.");
  }
  const names = (await git(cwd, "remote")).trim().split(/\s+/).filter(Boolean);
  const remotes = await Promise.all(
    names.map(async (name) => ({
      name,
      id: remoteId(await git(cwd, "remote", "get-url", name)),
    })),
  );
  const origin = remotes.find((r) => r.name === "origin")?.id ?? remotes[0]?.id;
  let base = input.baseRef,
    head = input.headRef,
    pr: string | null = null,
    prTitle: string | undefined,
    repo = origin ?? path.basename(cwd),
    url = origin ? "https://" + origin : null;
  if (input.pr) {
    const value = String(input.pr);
    let num = "",
      targetRepo = "";
    if (/^[1-9]\d*$/.test(value)) {
      num = value;
      targetRepo =
        remotes.find((r) => r.name === "upstream")?.id ?? origin ?? "";
      if (!targetRepo)
        throw Error("A PR number needs a matching repository remote.");
    } else {
      let u: URL;
      try {
        u = new URL(value);
      } catch {
        throw Error("Enter a PR URL or a positive PR number.");
      }
      const m = u.pathname.match(
        /^\/(.+?)(?:\/-\/merge_requests|\/pull|\/pull-requests)\/([1-9]\d*)\/?$/,
      );
      if (
        !m ||
        u.protocol !== "https:" ||
        u.username ||
        u.password ||
        u.search ||
        u.hash
      )
        throw Error("Enter a supported HTTPS pull request URL.");
      targetRepo = u.hostname.toLowerCase() + "/" + m[1].toLowerCase();
      num = m[2];
      pr = u.href;
    }
    const match = remotes.some((r) => r.id === targetRepo);
    if (!match || !base || !head) {
      let meta;
      try {
        meta = await lookup(targetRepo, num);
      } catch {
        throw Error(
          match
            ? "PR metadata unavailable. Supply explicit local base and head refs."
            : "PR repository does not match a checkout remote.",
        );
      }
      const baseId = remoteId(meta.base.repo.html_url),
        headId = remoteId(meta.head.repo?.html_url ?? "");
      if (
        baseId !== targetRepo ||
        (!match && !remotes.some((r) => r.id && r.id === headId))
      )
        throw Error("PR repository does not match the checkout or its fork.");
      if (typeof meta.title === "string") prTitle = meta.title;
      const remote = remotes.find(r => r.id === targetRepo);
      if (remote && targetRepo.startsWith("github.com/") && !base && !head) {
        await ensurePRCommits(cwd, remote.name, targetRepo, num, meta.base.sha, meta.head.sha, fetchApproval);
      }
      base = base || meta.base.sha;
      head = head || meta.head.sha;
    }
    repo = targetRepo;
    url = "https://" + repo;
    pr = pr ?? url + "/pull/" + num;
  }
  if (!head) throw Error("Choose a head ref for this walkthrough.");
  const pinned = await commit(cwd, head),
    baseSha = base ? await commit(cwd, base) : null;
  let mergeBase: string | null = null;
  if (baseSha) {
    try {
      mergeBase = (await git(cwd, "merge-base", baseSha, pinned)).trim();
    } catch {
      throw Error(
        "No local merge base. Fetch the shared history or choose related refs.",
      );
    }
  }
  return {
    input,
    ...(prTitle && {prTitle}),
    repo,
    checkout: cwd,
    url,
    pr,
    base: baseSha,
    head: pinned,
    mergeBase,
    actor: "local operator",
    audience,
    mode,
  };
}
const allowed =
  /\.(?:tsx?|jsx?|mjs|cjs|py|go|rs|java|kt|swift|rb|php|cs|c|cpp|h|sql|sh|md|toml|ya?ml|css|html|vue|svelte)$|(?:^|\/)(?:package\.json|\.husky\/commit-msg)$/i;
const excluded =
  /(?:^|\/)(?:\.env|credentials|secrets?|\.git|vendor|node_modules|dist|build)(?:[./_-]|$)|\.min\.|lock\.(?:ya?ml|json)/i;
export const secret = (s: string) =>
  (!!process.env.OPENAI_API_KEY && s.includes(process.env.OPENAI_API_KEY)) ||
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:proj-)?[\w-]{18,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|AKIA[A-Z\d]{16})|(?:api[_-]?key|password|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][^"'\s]{8,}["']/i.test(
    s,
  );
type FileEntry = { blob: string; file: string };
type Index = {
  files: FileEntry[];
  changed: Map<string, number>;
  beforeOnly: Set<string>;
  diffs: Map<string, string>;
};
const indexes = new Map<string, Index>();
const blobs = new Map<string, string>();
const maxBlobSize = 250_000;

function treeRows(output: string): FileEntry[] {
  return output.split("\0").flatMap(row => {
    const match = row.match(/^100(?:644|755) blob ([0-9a-f]+)\t([^\r\n]+)$/);
    return match && allowed.test(match[2]) && !excluded.test(match[2])
      ? [{ blob: match[1], file: match[2] }] : [];
  });
}

async function pinnedIndex(checkout: string, head: string, mergeBase: string | null,
                           paths: string[], signal?: AbortSignal) {
  const key = JSON.stringify([checkout, head, mergeBase, paths]);
  const cached = indexes.get(key);
  if (cached) {
    indexes.delete(key);
    indexes.set(key, cached);
    return cached;
  }
  const [tree, stats] = await Promise.all([
    runGit(checkout, ["ls-tree", "-rz", head, "--", ...paths], signal),
    mergeBase ? runGit(checkout, [
      "diff", "--no-ext-diff", "--no-textconv", "--no-renames",
      "--numstat", "-z", mergeBase, head, "--", ...paths,
    ], signal) : "",
  ]);
  const files = treeRows(tree);
  const changed = new Map<string, number>();
  for (const row of stats.split("\0")) {
    const match = row.match(/^(\d+|-)\t(\d+|-)\t([^\r\n]+)$/);
    if (match) changed.set(match[3], (Number(match[1]) || 0) + (Number(match[2]) || 0));
  }
  const beforeOnly = new Set<string>();
  if (mergeBase) {
    const existing = new Set(files.map(f => f.file));
    const deleted = [...changed.keys()].filter(file =>
      !existing.has(file) && allowed.test(file) && !excluded.test(file)).slice(0, 12);
    if (deleted.length) {
      const base = await runGit(checkout, ["ls-tree", "-z", mergeBase, "--", ...deleted], signal);
      for (const entry of treeRows(base)) {
        files.push(entry);
        beforeOnly.add(entry.file);
      }
    }
  }
  const index: Index = { files, changed, beforeOnly, diffs: new Map() };
  indexes.set(key, index);
  if (indexes.size > 6) indexes.delete(indexes.keys().next().value!);
  return index;
}

// Bound the bytes before reading content. Parse the batch as bytes so Unicode,
// binary files and embedded newlines cannot shift subsequent object boundaries.
async function readBlobs(checkout: string, selected: FileEntry[], signal?: AbortSignal) {
  const result = new Map<string, string>();
  const missing: string[] = [];
  for (const blob of new Set(selected.map(entry => entry.blob))) {
    const text = blobs.get(checkout + "\0" + blob);
    if (text === undefined) missing.push(blob);
    else result.set(blob, text);
  }
  if (!missing.length) return result;
  const sizes = await command("git", gitArgs(checkout, "cat-file", "--batch-check"), {
    signal, input: missing.join("\n") + "\n", timeout: 12000,
  });
  const small = sizes.trimEnd().split("\n").flatMap((row, i) => {
    const [id, type, size] = row.split(" ");
    if (type !== "blob" || id !== missing[i]) throw Error("Missing pinned Git object.");
    return Number(size) <= maxBlobSize ? [id] : [];
  });
  if (!small.length) return result;
  const bytes = await commandBytes("git", gitArgs(checkout, "cat-file", "--batch"), {
    signal, input: small.join("\n") + "\n", timeout: 12000, limit: small.length * (maxBlobSize + 256),
  });
  let offset = 0;
  for (const blob of small) {
    const boundary = bytes.indexOf(10, offset);
    const [id, type, size] = bytes.toString("ascii", offset, boundary).split(" ");
    const end = boundary + 1 + Number(size);
    if (id !== blob || type !== "blob" || boundary < 0 || bytes[end] !== 10)
      throw Error("Incomplete pinned Git object.");
    const text = bytes.toString("utf8", boundary + 1, end);
    offset = end + 1;
    if (text.includes("\0") || secret(text)) continue;
    result.set(blob, text);
    blobs.set(checkout + "\0" + blob, text);
    if (blobs.size > 96) blobs.delete(blobs.keys().next().value!);
  }
  return result;
}

export async function evidence(
  target: LessonTarget,
  query = "",
  signal?: AbortSignal,
  practice: {source:string; path:string; start:number; end:number; digest:string}[] = [],
): Promise<EvidenceRef[]> {
  signal?.throwIfAborted();
  const { checkout, head } = target;
  const guides = target.track?.source === "pinned-guides";
  const mergeBase = guides ? null : target.mergeBase;
  const paths = target.track?.paths ?? [];
  const { files, changed, beforeOnly, diffs } = await pinnedIndex(checkout, head, mergeBase, paths, signal);
  const course = target.track ? foundations(target.track.repositoryId, target.track.trackId, target.track.pack) : [];
  const stages = mergeBase ? [] : course;
  const overviewTrack = stages.length > 0 && (!query || query === target.track?.description);
  const schemaQuery = /\b(schemas?|tables?|erds?|entity.relationship)\b/i.test(query);
  const terms = query
    .toLowerCase()
    .split(/[^\w./]+/)
    .filter((s) => s.length > 2);
  const identifiers = [
    ...new Set(
      query.match(
        /\b(?:[a-z]+[A-Z]\w*|[A-Za-z]+_[A-Za-z_]\w*|[A-Za-z]+\.[A-Za-z_]\w*)\b/g,
      ) ?? [],
    ),
  ].slice(0, 3);
  const symbolFiles = new Set<string>();
  if (identifiers.length) {
    try {
      const matches = await runGit(checkout, [
        "grep",
        "-I",
        "-F",
        "-l",
        "-z",
        ...identifiers.flatMap((t) => ["-e", t]),
        head,
        "--",
        ...paths,
      ], signal);
      for (const match of matches.split("\0"))
        if (match.startsWith(head + ":"))
          symbolFiles.add(match.slice(head.length + 1));
    } catch {
      signal?.throwIfAborted();
      /* No matches or the bounded search budget was exhausted. */
    }
  }
  function score(f: string) {
    return (
      (schemaQuery && /(?:\.sql$|(?:^|\/)schema[./])/i.test(f) &&
        (!mergeBase || changed.has(f)) ? 100 : 0) +
      (symbolFiles.has(f) ? 60 : 0) +
      (changed.has(f) ? 30 : 0) +
      terms.filter((t) => f.toLowerCase().includes(t)).length * 40 +
      (/test|spec/.test(f) ? 2 : 0) +
      (/index|main|server|handler/.test(f) ? 5 : 0) -
      (/\.md$/.test(f) ? 4 : 0)
    );
  }
  const result: EvidenceRef[] = [];
  function add(
    file: string,
    text: string,
    kind: EvidenceRef["kind"],
    start: number,
    end: number,
    digest: string,
  ) {
    if (!text.trim() || secret(text)) return;
    const id = hash([kind, file, start, end, digest].join("|")).slice(0, 16);
    const sourceRevision = beforeOnly.has(file) ? mergeBase! : head;
    const url =
      target.url && target.repo.startsWith("github.com/")
        ? target.url +
          "/blob/" +
          sourceRevision +
          "/" +
          file.split("/").map(encodeURIComponent).join("/") +
          "#L" +
          start +
          "-L" +
          end
        : null;
    result.push({
      id,
      kind,
      path: file,
      url,
      start,
      end,
      revision: head,
      anchorRevision: sourceRevision,
      digest,
      retrieved: new Date().toISOString(),
      scope: checkout,
      text,
      freshness: "current",
    });
  }
  const ranked = files.map(entry => ({ ...entry, rank: score(entry.file) }))
    .sort((a, b) => b.rank - a.rank);
  const overview = target.pr && !paths.length && changed.size > 12 && !query;
  let overviewFiles = ranked;
  if (overview) {
    const bySize = ranked.filter((f) => changed.has(f.file)).sort(
      (a, b) => changed.get(b.file)! - changed.get(a.file)!,
    );
    const tests = /(?:^|[/._-])(?:__tests__|tests?|spec)(?:[/._-]|$)/i;
    const docs = /\.md$/i;
    overviewFiles = [...new Set([
      ...bySize.filter((f) => !tests.test(f.file) && !docs.test(f.file)).slice(0, 8),
      ...bySize.filter((f) => tests.test(f.file)).slice(0, 2),
      ...bySize.filter((f) => docs.test(f.file)).slice(0, 1),
      ...bySize,
    ])];
  }
  // Interleave the track's workspace boundaries so a large service cannot fill the bundle alone.
  const groups = paths.map((p) =>
    ranked.filter((f) => f.file === p || f.file.startsWith(p + "/")),
  );
  let selected = paths.length
    ? Array.from({ length: 12 }, (_, i) =>
        groups.flatMap((group) => (group[i] ? [group[i]] : [])),
      )
        .flat()
        .slice(0, 12)
    : overviewFiles.slice(0, 12);
  const anchors = new Map(stages.map(([file, ...markers]) => [file, markers]));
  if (stages.length) {
    // Resolve only files present inside the pinned track. A missing or renamed
    // file at an older revision must never widen the lesson to the worktree.
    const byPath = new Map(ranked.map(entry => [entry.file, entry]));
    const core = stages.flatMap(([file]) => byPath.get(file) ?? []);
    const supporting = (file: string) => gitSourceKind(file) !== "code" ||
      /(?:^|\/)(?:fixtures?|__fixtures__|generated|test-fixtures|__tests__)(?:\/|$)|\/index\.|Skeleton\./i.test(file);
    // A broad webhook question should keep provider-specific files optional.
    const focus = terms.filter(term => !/^(the|for|and|what|does|how|can|this|show|about|with|from|where|why|that|are|explain|work|which|when|into|please|provider|service)$/.test(term));
    const matches = overviewTrack ? [] : ranked.filter(({file}) => {
      if (symbolFiles.has(file)) return true;
      if (supporting(file) && !/\b(tests?|fixtures?|specs?|skeletons?)\b/i.test(query)) return false;
      const provider = file.match(/\/providers\/([^/]+)\//)?.[1];
      if (provider && !focus.some(t => t.includes(provider) || provider.split("-").includes(t))) return false;
      const name = file.toLowerCase();
      return focus.some(term => name.includes(term));
    });
    const extra = matches.sort((a,b) =>
      Number(symbolFiles.has(b.file)) - Number(symbolFiles.has(a.file)) ||
      Number(supporting(a.file)) - Number(supporting(b.file)) || b.rank - a.rank);
    const fallback = core.length < stages.length
      ? ranked.filter(e => !supporting(e.file) && !e.file.includes("/providers/")) : [];
    const prioritized = [...new Set([...core, ...extra, ...fallback])];
    if (prioritized.length) selected = prioritized.slice(0,12);
  } else if (mergeBase && course.length) {
    // Explicit track comparisons prioritize the actual changes, including deletions.
    selected = [...new Set([...ranked.filter(f => changed.has(f.file)), ...selected])].slice(0,12);
  }
  const contents = await readBlobs(checkout, selected, signal);
  for (const { file, blob } of selected) {
    signal?.throwIfAborted();
    const full = contents.get(blob);
    if (full === undefined) continue;
    const lines = full.replace(/\n$/, "").split("\n");
    if (guides) {
      const offsets = new Set([0]);
      const keywords = new Set(
        terms.filter(
          (t) =>
            ![
              "the",
              "what",
              "how",
              "and",
              "when",
              "from",
              "does",
              "are",
              "for",
              "with",
            ].includes(t),
        ),
      );
      const headings = lines
        .flatMap((line, index) => {
          if (!/^#{2,4} /.test(line)) return [];
          const words = line.toLowerCase().match(/[a-z0-9-]+/g) ?? [];
          const score = words.filter((w) => keywords.has(w)).length;
          return score ? [{ index, score }] : [];
        })
        .sort((a, b) => b.score - a.score);
      for (const section of courseFor(target.track)?.sections ?? []) {
        if (section.path !== file) continue;
        const index = lines.findIndex(line => line.trim() === section.heading);
        if (index >= 0) offsets.add(Math.max(0,index - 48));
      }
      if (headings.length && headings[0].index >= 32)
        offsets.add(headings[0].index);
      for (const offset of offsets) {
        const text = lines
          .slice(offset, offset + 65)
          .join("\n")
          .slice(0, 6500);
        add(
          file,
          text,
          "guide",
          offset + 1,
          offset + text.split("\n").length,
          blob,
        );
      }
      continue;
    }
    if (schemaQuery && /\.sql$/i.test(file) && !beforeOnly.has(file)) {
      let count = 0;
      for (let i = 0; i < lines.length && count < 12; i++) {
        if (!/^\s*CREATE (?:TABLE|SCHEMA|TRIGGER)\b/i.test(lines[i])) continue;
        let end = i;
        while (end + 1 < lines.length && end - i < 48 && !/;/.test(lines[end]))
          end++;
        const excerpt = lines.slice(i, end + 1).join("\n").slice(0, 6500);
        add(file, excerpt, "code", i + 1, i + excerpt.split("\n").length, blob);
        count++;
      }
    }
    let start = 1;
    if (mergeBase && changed.has(file)) {
      let diff = diffs.get(file);
      if (diff === undefined) {
        diff = await runGit(checkout, [
          "diff", "--no-ext-diff", "--no-textconv", "--no-renames",
          "-U3", mergeBase, head, "--", file,
        ], signal);
        if (!secret(diff) && diff.length < 100_000 && diffs.size < 32) diffs.set(file, diff);
      }
      const hunks = diff.split(/(?=^@@ )/m).slice(1);
      for (const hunk of hunks.slice(0, 4)) {
        const m = hunk.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
        if (!m) continue;
        if (beforeOnly.has(file)) {
          const baseSpan = hunk.match(/^@@ -(\d+)(?:,(\d+))?/);
          if (baseSpan)
            add(
              file,
              hunk.slice(0, 5000),
              "diff",
              +baseSpan[1],
              +baseSpan[1] + Number(baseSpan[2] ?? 1) - 1,
              hash(hunk),
            );
          continue;
        }
        if (!Number(m[2] ?? 1)) continue;
        start = Math.max(1, +m[1]);
        add(
          file,
          hunk.slice(0, 5000),
          "diff",
          start,
          start + Number(m[2] ?? 1) - 1,
          hash(hunk),
        );
      }
    }
    if (beforeOnly.has(file)) continue;
    const markers = anchors.get(file);
    if (markers) {
      const starts = new Set<number>();
      for (const marker of markers) {
        const line = lines.findIndex(l => l.includes(marker));
        if (line >= 0) starts.add(Math.max(0, line - 8));
      }
      if (symbolFiles.has(file)) {
        const line = lines.findIndex(l => identifiers.some(id => l.includes(id)));
        if (line >= 0) starts.add(Math.max(0, line - 8));
      }
      if (!starts.size) starts.add(0);
      for (const offset of starts) {
        const text = lines.slice(offset, offset + 65).join("\n").slice(0,6500);
        add(file, text, gitSourceKind(file), offset + 1, offset + text.split("\n").length, blob);
      }
      continue;
    }
    if (stages.length && file.includes("/providers/") && /WebhookAdapter\.ts$/.test(file)) {
      const method = lines.findIndex(l => l.includes("parseWebhookEvent("));
      if (method >= 0) start = Math.max(1,method - 7);
    }
    const hit = (!stages.length || start === 1) && terms.length
      ? lines.findIndex((l) => terms.some((t) => l.toLowerCase().includes(t)))
      : -1;
    if (hit >= 0) start = Math.max(1, hit - 8);
    const excerpt = lines.slice(start - 1, start + 64);
    add(
      file,
      excerpt.join("\n").slice(0, 6500),
      gitSourceKind(file),
      start,
      start + excerpt.join("\n").slice(0, 6500).split("\n").length - 1,
      blob,
    );
  }
  // A deep dive may cite a range outside today's opening search. Restore it
  // only from the same Git blob within the current track's pinned tree.
  if (practice.length) {
    const byPath = new Map(files.map(file => [file.file, file]));
    const ranges = practice.filter(p => byPath.get(p.path)?.blob === p.digest &&
      !beforeOnly.has(p.path) && !result.some(e => e.id === p.source)).slice(0, 24);
    const extra = await readBlobs(checkout, ranges.map(p => byPath.get(p.path)!), signal);
    for (const p of ranges) {
      const text = extra.get(p.digest)?.split("\n").slice(p.start-1, p.end).join("\n").slice(0,6500);
      if (text && !result.some(e=>e.id===p.source))
        add(p.path, text, gitSourceKind(p.path), p.start, p.end, p.digest);
    }
  }
  return result;
}
export async function verifyAccess(t: LessonTarget, signal?: AbortSignal) {
  await access(t.checkout);
  await Promise.all([
    commit(t.checkout, t.head, signal),
    t.mergeBase ? commit(t.checkout, t.mergeBase, signal) : undefined,
  ]);
}

// Rank tracked files, then select short windows around relevant lines. The
// index and blob reader apply the same size, symlink and credential exclusions
// as lessons. No input from the conversation is used as a Git ref or path.
export async function investigateGit(
  target: LessonTarget,
  query: string,
  signal: AbortSignal,
  needles: string[] = [],
  allowedPaths: string[] = [],
) {
  const { checkout, head, repo } = target;
  const { files } = await pinnedIndex(checkout, head, null, allowedPaths, signal);
  // Follow literal references in the pinned tree. Only files admitted by the
  // existing index and blob filters can become evidence.
  const hits = new Set<string>();
  if (needles.length) {
    const names = await command("git", gitArgs(checkout, "grep", "-IlzF",
      ...needles.flatMap(n => ["-e", n]), head, "--", ...allowedPaths),
      { signal, timeout: 20000, limit: 8000000, allowNoMatch: true });
    for (const entry of names.split("\0"))
      if (entry.startsWith(head + ":")) hits.add(entry.slice(head.length + 1));
  }
  const terms = [
    ...new Set(query.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) ?? []),
  ]
    .filter(
      (t) =>
        ![
          "the",
          "can",
          "you",
          "and",
          "for",
          "how",
          "are",
          "why",
          "but",
          "not",
          "what",
          "that",
          "this",
          "from",
          "with",
          "could",
          "would",
          "have",
          "does",
          "guide",
          "guides",
          "actual",
          "check",
          "into",
          "about",
          "beyond",
          "look",
          "investigate",
          "which",
          "when",
          "where",
          "there",
          "these",
          "think",
          "code",
          "should",
          "files",
          "service",
          "workflow",
          "workflows",
        ].includes(t),
    )
    .slice(-45);
  const focus = new Set(
    query
      .split("\n")
      .at(-1)
      ?.toLowerCase()
      .match(/[a-z][a-z0-9_-]{2,}/g),
  );
  const release =
    /release|version|bump|commit|deploy|image.tag|build|lint|scope/i.test(
      query,
    );
  const pack = packFor(target);
  const hints = pack?.repositories.some(r=>remote(r)===repo) ? pack : undefined;
  const paths = [...(hints?.releasePaths ?? []), ".github/workflows/ci.yml", ".github/workflows/deploy.yml", "package.json"];
  const score = (line: string) =>
    terms.reduce(
      (n, t) => n + (line.includes(t) ? Math.min(12, t.length) : 0),
      0,
    );
  const ranked = files
    .flatMap((entry) => {
      const name = entry.file.toLowerCase();
      if (/\.(?:md|mdx|rst|adoc)$|(?:^|\/)package-lock.json$/.test(name))
        return [];
      const rank =
        score(name) +
        (hits.has(entry.file) ? 150 : 0) +
        (query.includes(entry.file) ? 200 : 0) +
        (name.endsWith("/index.ts") || /^(?:main|index|app|server)\./.test(name)
          ? 1
          : 0) +
        (release && paths.includes(name) ? 100 - paths.indexOf(name) : 0) +
        (release &&
        /commit-msg|commitlint|semantic-pr|pr-title|lint-commit|conventional-commit/.test(
          name,
        )
          ? 80
          : 0) +
        (release &&
        /services\/[^/]+\/values\.ya?ml$/.test(name) &&
        terms.includes(name.split("/").at(-2)!)
          ? 70 +
            (name
              .split("/")
              .some(
                (part) =>
                  focus.has(part) && /^(dev|prod|stage|staging)$/.test(part),
              )
              ? 60
              : 0)
          : 0) +
        (/\.github\/workflows/.test(name) && /workflows?/i.test(query) ? 4 : 0);
      return rank ? [{ ...entry, rank }] : [];
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 28);
  const contents = await readBlobs(checkout, ranked, signal);
  const windows = [];
  for (const { file, blob, rank } of ranked) {
    const lines = contents.get(blob)?.split("\n");
    if (!lines) continue;
    const candidates = lines
      .map((line, index) => {
        const match =
          release &&
          (/commitlint|semantic-pull-request|image\.tag|^image:/.test(line) ||
            hints?.releaseHints?.some(h=>line.includes(h)));
        const direct = needles.some(n => line.includes(n));
        return { index, weight: (direct ? 180 : 0) + (match ? 60 : 0) + score(line.toLowerCase()) };
      })
      .sort((a, b) => b.weight - a.weight);
    const offsets: number[] = [];
    for (const { index, weight } of candidates) {
      const offset = Math.max(0, index - 12);
      if (offsets.some((n) => Math.abs(n - offset) < 34)) continue;
      if (offsets.length && (!weight || offsets.length >= 3)) break;
      offsets.push(offset);
      const text = lines
        .slice(offset, offset + 40)
        .join("\n")
        .slice(0, 3200);
      if (!text.trim()) continue;
      const start = offset + 1,
        end = offset + text.split("\n").length;
      const ref: EvidenceRef & { repository: string } = {
        id: hash(JSON.stringify([repo, head, file, start, end, blob])).slice(
          0,
          20,
        ),
        repository: repo,
        scope: checkout,
        revision: head,
        anchorRevision: head,
        digest: blob,
        path: file,
        kind: gitSourceKind(file),
        start,
        end,
        text,
        freshness: "current",
        retrieved: new Date().toISOString(),
        url: target.url
          ? target.url +
            "/blob/" +
            head +
            "/" +
            file.split("/").map(encodeURIComponent).join("/") +
            "#L" +
            start +
            "-L" +
            end
          : null,
      };
      windows.push({ ref, rank: rank + weight - (offsets.length - 1) * 18 });
    }
  }
  windows.sort((a, b) => b.rank - a.rank);
  // Reserve coverage for distinct files before filling in more hunks.
  const best = new Map<string, (typeof windows)[number]>();
  for (const w of windows) if (!best.has(w.ref.path)) best.set(w.ref.path, w);
  return [...new Set([...Array.from(best.values()).slice(0, 7), ...windows])]
    .slice(0, 14)
    .map((w) => w.ref);
}
