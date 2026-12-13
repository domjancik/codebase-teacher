import { investigationPeers } from "./catalog";
import { git, pin, secret, verifyAccess } from "./git";
import { configKeys, type ConfigExample } from "../shared/config-examples";
import type { BoardScene, Lesson, LessonTarget } from "../shared/types";

import { deploymentRepo as repo, deploymentSources, pack } from "./pack";

export async function configTarget(l: Lesson) {
  if (!repo || !deploymentSources.includes(l.target.repo)) return;
  if (l.target.repo === repo) return l.target;
  const saved =
    l.investigation?.pins.find((t) => t.repo === repo) ?? l.configPin;
  if (saved?.repo === repo) return saved;
  const [peer] = await investigationPeers([pack!.deployment!.repository], l.target);
  if (!peer) return;
  const target = await pin(
    { checkoutPath: peer.checkout, headRef: "HEAD", baseRef: null, pr: null },
    "Explain",
    l.target.audience,
  );
  if (target.repo === repo && target.checkout === peer.checkout) return target;
}

// Only expose contiguous, simple values from the two teaching sections.
export function snippet(raw: string, section: ConfigExample["section"]) {
  if (secret(raw)) return;
  const rows = raw.split(/\r?\n/);
  const index = rows.indexOf(section + ":");
  if (index < 0 || index !== rows.lastIndexOf(section + ":")) return;
  const field =
    section === "image"
      ? /^  tag: ["']?[\w.-]+["']?\s*$/
      : /^  (?:enabled: (?:true|false)|(?:minReplicas|maxReplicas|targetCPUUtilizationPercentage|targetMemoryUtilizationPercentage): \d+)\s*$/;
  const lines = [rows[index]];
  for (const row of rows.slice(index + 1, index + 7)) {
    if (!field.test(row)) break;
    lines.push(row);
  }
  if (lines.length > 1) return { start: index + 1, lines };
}

export async function configExamples(target: LessonTarget, scene: BoardScene) {
  if (!repo || target.repo !== repo) return [];
  await verifyAccess(target);
  const regions = [
    ...new Set(
      [scene.title, ...scene.steps.map((s) => s.label)]
        .join(" ")
        .match(/\b[a-z]{2}-[a-z]+-\d\b/g),
    ),
  ];
  if (regions.length > 1) return [];
  const root = "regions/" + (regions[0] ?? pack!.deployment!.region);
  const files = (
    await git(target.checkout, "ls-tree", "-r", target.head, "--", root)
  )
    .split("\n")
    .flatMap((row) => {
      const match = row.match(
        /^100(?:644|755) blob ([a-f0-9]+)\t(regions\/[a-z0-9-]+\/(dev|stage|prod)\/services\/([\w-]+)\/values\.yaml)$/,
      );
      return match
        ? [
            {
              blob: match[1],
              path: match[2],
              environment: match[3],
              service: match[4],
            },
          ]
        : [];
    });
  const names = new Set(files.map((f) => f.service));
  const services = (text: string) => [
    ...new Set(
      text
        .toLowerCase()
        .match(/[\w-]+/g)
        ?.filter((t) => names.has(t)),
    ),
  ];
  const context = services(
    [scene.title, ...scene.steps.map((s) => s.label)].join(" "),
  );
  const result: ConfigExample[] = [];
  const reads = new Map<string, string>();
  for (const step of scene.steps) {
    const local = services(step.label);
    const candidates = local.length ? local : context;
    if (candidates.length !== 1) continue;
    const keys = configKeys(step.label);
    for (const section of ["hpa", "image"] as const) {
      const key = keys[section];
      if (!key) continue;
      const envs = /\bstag(?:e|ing)\b/i.test(step.label)
        ? ["stage"]
        : /\bprod(?:uction)?\b/i.test(step.label) &&
            !/\bdev\b/i.test(step.label)
          ? ["prod"]
          : /\bdev\b/i.test(step.label) &&
              !/\bprod(?:uction)?\b/i.test(step.label)
            ? ["dev"]
            : section === "hpa"
              ? ["prod", "dev"]
              : ["dev", "prod"];
      for (const environment of envs) {
        const file = files.find(
          (f) => f.environment === environment && f.service === candidates[0],
        );
        if (!file) continue;
        if (!reads.has(file.blob))
          reads.set(
            file.blob,
            await git(target.checkout, "cat-file", "blob", file.blob),
          );
        const block = snippet(reads.get(file.blob)!, section);
        if (!block) continue;
        const highlight = block.lines.findIndex((row) =>
          row
            .trimStart()
            .toLowerCase()
            .startsWith(key.toLowerCase() + ":"),
        );
        const line =
          highlight > 0
            ? highlight
            : Math.max(0, block.lines.indexOf("  enabled: false"));
        const prior = result.find(
          (r) =>
            r.path === file.path &&
            r.section === section &&
            r.highlight === line,
        );
        if (prior) prior.stepIds.push(step.id);
        else
          result.push({
            ...block,
            repository:repo,
            path: file.path,
            environment,
            service: file.service,
            section,
            revision: target.head,
            stepIds: [step.id],
            highlight: line,
          });
        if (result.length >= 6) return result;
      }
    }
  }
  return result;
}
