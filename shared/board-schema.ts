import { layouts } from "./presentation";
import { flowStop } from "./flow";
import { z } from "zod";
const ids = z.array(z.string());
const common = {
  layout: z.enum(layouts).optional(),
  flow: z.array(flowStop).min(2).optional(),
  parentId: z.string().optional(),
  id: z.string().min(1),
  title: z.string(),
  revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  freshness: z.enum(["current", "historical", "stale", "unverified"]),
  evidence: ids.min(1),
  claimIds: ids,
  steps: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        node: z.string().optional(),
          group: z.string().optional(),
        evidence: ids.min(1),
        claimIds: ids,
        kind: z
          .enum([
            "implemented",
            "tested",
            "intended",
            "observed",
            "inferred",
            "unresolved",
          ])
          .optional(),
      }),
    )
    .min(1),
  scenarios: z
    .array(z.object({ name: z.string(), steps: ids.min(1) }))
    .optional(),
};
export const boardScene = z
  .discriminatedUnion("type", [
    z
      .object({ ...common, type: z.literal("code"), source: z.string() })
      .strict(),
    z
      .object({ ...common, type: z.literal("diff"), source: z.string() })
      .strict(),
    z.object({ ...common, type: z.literal("timeline") }).strict(),
    z.object({ ...common, type: z.literal("comparison") }).strict(),
    z
      .object({
        ...common,
        type: z.literal("graph"),
        edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })),
      })
      .strict(),
  ])
  .refine((s) => {
    const steps = new Set(s.steps.map((p) => p.id));
    return (
      steps.size === s.steps.length &&
      (!s.flow || s.flow.every((stop,i) => !!s.steps[stop.claim] && (stop.via === "start") === (i === 0))) &&
      s.steps.every(
        (p) =>
          p.evidence.every((id) => s.evidence.includes(id)) &&
          p.claimIds.every((id) => s.claimIds.includes(id)),
      ) &&
      (!("source" in s) || s.evidence.includes(s.source)) &&
      (s.type !== "graph" ||
        s.edges.every((edge) => steps.has(edge.from) && steps.has(edge.to))) &&
      (!s.scenarios ||
        s.scenarios.every((p) => p.steps.every((id) => steps.has(id))))
    );
  }, "Invalid scene references.");
