import { z } from "zod";
import { flowStop } from "../shared/flow";

const text = z.string().trim().min(1);
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);
const relative = z
  .string()
  .regex(/^(?!\/|[-:])(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\\x00-\x1f*?\[\]]+$/);
const list = z.array(text).min(1);
const scene = z.strictObject({
  title: text,
  goal: text,
  question: text,
  claims: z.array(z.strictObject({ text, evidence: list })).min(1),
  flow: z.array(flowStop).min(2),
});
const track = z.strictObject({
  sources: z
    .strictObject({
      schemaVersion: z.literal(1),
      investigate: z.array(
        z.strictObject({
          repository: id,
          paths: z.array(relative).min(1),
        }),
      ),
    })
    .optional(),
  id,
  title: text,
  description: text,
  paths: z.array(relative).min(1),
  source: z.literal("pinned-guides").optional(),
  topics: list.optional(),
  summary: text.optional(),
  stages: z.array(z.strictObject({ path: relative, anchors: list })).optional(),
  sections: z
    .array(z.strictObject({ path: relative, heading: text }))
    .optional(),
  intro: z
    .strictObject({
      passages: z
        .array(z.strictObject({ id, path: relative, quotes: list }))
        .min(1),
      first: scene,
      next: scene,
      slower: scene.optional(),
    })
    .optional(),
});
const repo = z.strictObject({
  id,
  owner: id,
  name: text,
  system: text,
  tracks: z.array(track),
});
const fields = {
  id,
  version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  links: z.record(id, id).optional(),
  relations: z
    .array(z.strictObject({ repositories: z.array(id).min(2), keywords: list }))
    .optional(),
  deployment: z
    .strictObject({ repository: id, sources: z.array(id).min(1), region: id })
    .optional(),
  releasePaths: z.array(relative).optional(),
  releaseHints: list.optional(),
};
export const packSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    ...fields,
    repositories: z.array(repo).min(1),
  })
  .superRefine((data, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    function unique(values: string[], scope: string) {
      if (new Set(values).size !== values.length)
        fail("Duplicate entry in " + scope);
    }
    const repos = data.repositories.map((r) => r.id);
    unique(repos, "repositories");
    const deployment = data.deployment;
    for (const name of [
      ...(data.relations ?? []).flatMap((r) => r.repositories),
      ...(deployment ? [deployment.repository, ...deployment.sources] : []),
    ])
      if (!repos.includes(name)) fail("Unknown repository " + name);
    for (const r of data.repositories) {
      if (data.links?.[r.id] && data.links[r.id] !== r.owner)
        fail("Conflicting owner for " + r.id);
      unique(
        r.tracks.map((t) => t.id),
        r.id,
      );
      for (const t of r.tracks) {
        const key = r.id + "/" + t.id;
        if (t.id === "pull-request") fail("Reserved track " + key);
        unique(t.topics ?? [], key);
        unique(t.paths, key);
        const rules = t.sources?.investigate ?? [];
        unique(
          rules.map((rule) => rule.repository),
          key,
        );
        for (const rule of rules) {
          if (!repos.includes(rule.repository))
            fail("Unknown repository " + rule.repository);
          unique(rule.paths, key);
        }
        const intro = t.intro;
        for (const item of [
          ...(t.stages ?? []),
          ...(t.sections ?? []),
          ...(intro?.passages ?? []),
        ])
          if (
            !t.paths.some(
              (p) =>
                item.path === p ||
                item.path.startsWith(p.replace(/\/$/, "") + "/"),
            )
          )
            fail(key + " references a file outside its paths: " + item.path);
        if (!intro) continue;
        if (!t.source) fail(key + " needs pinned guides for an intro");
        const ids = intro.passages.map((p) => p.id);
        unique(ids, key);
        for (const s of [intro.first, intro.next, intro.slower]) {
          if (!s) continue;
          if (s.claims.some((c) => c.evidence.some((e) => !ids.includes(e))))
            fail("Unknown passage in " + key);
          if (
            s.flow.some(
              (f, i) =>
                f.claim >= s.claims.length || (f.via === "start") !== (i === 0),
            )
          )
            fail("Invalid flow in " + key);
        }
      }
    }
  });
export type Pack = z.infer<typeof packSchema>;

// The seed format stored a checklist as "outline". Never guess an unversioned format.
const seed = z.strictObject({
  schemaVersion: z.literal(0),
  ...fields,
  repositories: z.array(
    repo.extend({
      tracks: z.array(
        track.omit({ topics: true }).extend({ outline: list.optional() }),
      ),
    }),
  ),
});
export function parsePack(value: unknown): Pack {
  const { schemaVersion } = z
    .object({ schemaVersion: z.number().int() })
    .parse(value);
  if (schemaVersion === 1) return packSchema.parse(value);
  if (schemaVersion !== 0)
    throw Error("Unsupported pack schema version " + schemaVersion);
  const old = seed.parse(value);
  return packSchema.parse({
    ...old,
    schemaVersion: 1,
    repositories: old.repositories.map((r) => ({
      ...r,
      tracks: r.tracks.map(({ outline, ...t }) =>
        outline ? { ...t, topics: outline } : t,
      ),
    })),
  });
}
