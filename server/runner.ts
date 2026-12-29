import { demonstration, type Demonstration } from "./memory";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { layouts } from "../shared/presentation";
import { flowStop } from "../shared/flow";
import { z } from "zod";
import { config, root, worker, type Provider } from "./config";
import { command, CommandError } from "./process";
import { streamCodex, disabledFeatures } from "./codex-stream";
import { hash } from "./git";
const refs = z.array(z.string());
export const claimSchema = z
  .object({
    text: z.string(),
    kind: z.enum([
      "implemented",
      "tested",
      "intended",
      "observed",
      "inferred",
      "unresolved",
    ]),
    evidence: refs,
  })
  .strict();
export const output = z
  .object({
    claims: z.array(claimSchema),
    assessments: z.array(
      z
        .object({
          status: z.enum([
            "supported",
            "conflicting",
            "incomplete",
            "not verifiable",
          ]),
          feedback: z.string(),
          quote: z.string(),
          evidence: refs,
        })
        .strict(),
    ),
    question: z.string(),
    scene: z.enum(["code", "diff", "timeline", "graph", "comparison"]),
    title: z.string(),
    edges: z.array(
      z.object({ from: z.number().int(), to: z.number().int() }).strict(),
    ),
    scenarios: z.array(
      z.object({ name: z.string(), steps: z.array(z.number().int()) }).strict(),
    ),
    goal: z.string(),
    owners: refs,
    invariants: refs,
    unknowns: refs,
    next: z.enum(["listening", "prediction", "clarify", "open"]),
  })
  .strict();
const visualClaim = claimSchema.extend({showSource:z.string().nullable()});
export const guidedOutput = output.extend({
  claims:z.array(visualClaim),
  flow: z.array(flowStop),
  assessments: output.shape.assessments.max(0),
});
const topicClaim = z.object({topic:z.string(),claim:z.number().int()});
export const trackedOutput = guidedOutput.extend({
  introduced: topicClaim.nullable(),
  coverage: z.array(topicClaim),
  understanding: topicClaim.extend({learnerQuote:z.string()}).nullable(),
});
const walkthroughOutput = output.extend({
  claims: z.array(visualClaim.extend({stop: z.number().int().nonnegative()})),
  assessments: output.shape.assessments.max(0),
});
const diagramOutput = output.extend({
  scene: z.literal("graph"),
  layout: z.enum(layouts),
  claims: z.array(visualClaim.extend({ node: z.string().min(1), group:z.string() })).min(1),
  edges: z.array(z.object({
    from: z.number().int(), to: z.number().int(), label: z.string().min(1),
  }).strict()),
});
const coachingMove = z.enum(["invite continuation", "clarify", "correct", "give requested help", "check transfer"]);
const coachingOutput = output.extend({ coachingMove });
const steeringFields = {
  demonstration: demonstration.nullable(),
  learnerIntent: z.enum(["answer or question", "direction", "hint only"]),
  // Null keeps the previous setting. An empty string clears it.
  updatedDirections: z.string().max(600).nullable(),
};
export type Output = Omit<z.infer<typeof output>, "claims" | "edges"> & {
  introduced?: z.infer<typeof trackedOutput>["introduced"];
  understanding?: z.infer<typeof trackedOutput>["understanding"];
  coverage?: {topic:string;claim:number}[];
  flow?: z.infer<typeof flowStop>[];
  demonstration?: Demonstration | null;
  learnerIntent?: z.infer<typeof steeringFields.learnerIntent>;
  updatedDirections?: string | null;
  coachingMove?: z.infer<typeof coachingMove>;
  layout?: typeof layouts[number];
  claims: (z.infer<typeof claimSchema> & { node?: string; group?: string; showSource?: string|null; stop?: number })[];
  edges: { from: number; to: number; label?: string }[];
};
export const skill = readFileSync(
  path.join(root, "skills/system-teacher/SKILL.md"),
  "utf8",
);
export function jsonSchema(schema: z.ZodType) {
  const { $schema, ...body } = z.toJSONSchema(schema);
  return body;
}
export function codexArgs(schema: object, deep = false) {
  const schemaFile = path.join(worker, hash(JSON.stringify(schema)) + ".json");
  writeFileSync(schemaFile, JSON.stringify(schema), { mode: 0o600 });
  return [
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--ephemeral",
    "--model", config.runner.codexModel,
    "-c", "model_reasoning_effort=" + JSON.stringify(deep && config.runner.codexEffort !== "xhigh" ? "high" : config.runner.codexEffort),
    ...(config.runner.codexSpeed === "fast" ? ["-c", 'service_tier="fast"'] : []),
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "-c",
    'approval_policy="never"',
    "-c",
    'web_search="disabled"',
    ...disabledFeatures,
    "--json",
    "--output-schema",
    schemaFile,
    "-",
  ];
}
export function parseResult(p: Provider, s: string) {
  if (p === "claude") {
    const envelope = JSON.parse(s);
    if (envelope.is_error || !envelope.structured_output)
      throw Error("Claude returned no structured result.");
    return envelope.structured_output;
  }
  let last;
  for (const line of s.trim().split("\n")) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === "item.completed" && e.item?.type === "agent_message")
      last = e.item.text;
    if (e.type === "turn.failed" || e.type === "error")
      throw Error("Codex reported a failed turn.");
    if (
      e.type === "item.completed" &&
      [
        "command_execution",
        "mcp_tool_call",
        "file_change",
        "web_search",
      ].includes(e.item?.type)
    )
      throw Error("Unexpected tool use in teaching pass.");
  }
  if (!last) throw Error("Codex returned no structured result.");
  return JSON.parse(last);
}
export type RunEvent =
  | { type: "started" | "progress" | "cancelled" }
  | { type: "completed"; value: Output }
  | { type: "failed"; reason: string };
export interface TeachingRunner {
  run(
    request: { prompt: string; walkthrough?: boolean; guided?: boolean; tracked?: boolean; diagram?: boolean; coaching?: boolean; steering?: boolean; onDelta?: (delta: string) => void },
    signal: AbortSignal,
  ): AsyncGenerator<RunEvent>;
}
export type StructuredTransport = (
  schema: object, prompt: string, signal: AbortSignal,
) => Promise<unknown>;

export function managedRunner(transport: StructuredTransport): TeachingRunner {
  return teachingRunner({ transport });
}

export function runner(
  p: Provider,
  bin = config.runner[p === "codex" ? "codexBin" : "claudeBin"],
): TeachingRunner {
  return teachingRunner({ p, bin });
}

function teachingRunner(adapter: { transport: StructuredTransport } | { p: Provider; bin: string }): TeachingRunner {
  return {
    async *run({ prompt, walkthrough, guided, tracked, diagram, coaching, steering, onDelta }, signal) {
      yield { type: "started" };
      try {
        const baseSchema = walkthrough ? walkthroughOutput : diagram ? diagramOutput : coaching ? coachingOutput : tracked ? trackedOutput : guided ? guidedOutput : output;
        const resultSchema = steering ? baseSchema.extend(steeringFields) : baseSchema;
        const schema = jsonSchema(resultSchema);
        // Place teaching intent and feedback before claims so each streamed
        // block can be checked against its mode before displaying it.
        if (onDelta && "properties" in schema) {
          const props = schema.properties!;
          const order = ["learnerIntent", "coachingMove", "assessments", "flow", "claims"];
          schema.properties = Object.fromEntries([...order, ...Object.keys(props)]
            .filter(name => Object.hasOwn(props, name)).map(name => [name, props[name]]));
        }
        if ("transport" in adapter) {
          signal.throwIfAborted();
          yield { type: "progress" };
          const result = await adapter.transport(schema, skill + "\n\n" + prompt, signal);
          signal.throwIfAborted();
          yield { type: "completed", value: resultSchema.parse(result) };
          return;
        }
        const { p, bin } = adapter;
        if (p === "codex" && onDelta && bin === "codex") {
          let received = false;
          try {
            const result = await streamCodex(bin, skill + "\n\n" + prompt, schema, signal, delta => {
              received = true;
              onDelta(delta);
            });
            yield {type:"completed", value: resultSchema.parse(result)};
            return;
          } catch (error) {
            // Older installations can still run the isolated exec adapter.
            if (signal.aborted || received || error instanceof CommandError) throw error;
          }
        }
        yield { type: "progress" };
        const raw = await structuredCommand(p, schema, skill + "\n\n" + prompt, signal, {bin, coaching});
        const value = resultSchema.parse(parseResult(p, raw));
        if (signal.aborted) yield { type: "cancelled" };
        else yield { type: "completed", value };
      } catch (e) {
        if (signal.aborted) yield { type: "cancelled" };
        else
          yield {
            type: "failed",
            reason:
              e instanceof CommandError
                ? e.message
                : "Invalid structured reply. Retry this turn.",
          };
      }
    },
  };
}

export async function structuredCommand(
  p: Provider,
  schema: object,
  input: string,
  signal: AbortSignal,
  {bin = config.runner[p === "codex" ? "codexBin" : "claudeBin"], coaching, deep}:
    {bin?:string; coaching?:boolean; deep?:boolean} = {},
) {
  const args =
    p === "codex"
      ? codexArgs(schema, deep)
      : [
          "-p",
          "--restricted",
          ...(deep ? ["--effort", "high"] : coaching ? ["--effort", "low"] : []),
          "--strict-mcp-config",
          "--mcp-config",
          '{"mcpServers":{}}',
          "--tools",
          "",
          "--permission-mode",
          "dontAsk",
          "--no-session-persistence",
          "--disable-slash-commands",
          "--output-format",
          "json",
          "--json-schema",
          JSON.stringify(schema),
        ];
  const raw = await command(bin, args, {
    input,
    signal,
    timeout: deep ? 300000 : 150000,
  });
  return raw;
}
