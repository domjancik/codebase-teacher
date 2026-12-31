import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";
import defaults from "../teacher.config.example.json";
export const root = fileURLToPath(new URL("../", import.meta.url));
export const data = path.resolve(
  process.env.TEACHER_DATA_DIR || path.join(root, ".teacher"),
);
export const worker = path.join(data, "work");
for (const dir of [data, worker, path.join(data, "blobs")])
  mkdirSync(dir, { recursive: true, mode: 0o700 });
const envPath = path.join(root, ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);
export const provider = z.enum(["codex", "claude"]);
export type Provider = z.infer<typeof provider>;
export const targetInput = z
  .object({
    checkoutPath: z.string().trim().min(1).nullable(),
    pr: z.union([z.string().trim(), z.number().int().positive()]).nullable(),
    baseRef: z.string().trim().nullable(),
    headRef: z.string().trim().nullable(),
  })
  .strict();
export const configSchema = z
  .object({
    runner: z
      .object({
        provider,
        codexBin: z.string().min(1),
        codexModel: z.string().regex(/^[a-zA-Z0-9._-]+$/),
        codexEffort: z.enum(["low", "medium", "high", "xhigh"]),
        codexSpeed: z.enum(["standard", "fast"]),
        claudeBin: z.string().min(1),
      })
      .strict(),
    unblocked: z
      .object({
        serverName: z.string().regex(/^[\w .-]+$/),
        via: z.enum(["active", "codex", "claude"]),
        ttlMinutes: z.number().positive(),
      })
      .strict(),
    target: targetInput,
  })
  .strict();
const overridePath =
  process.env.TEACHER_CONFIG ?? path.join(root, "teacher.config.local.json");
const local = existsSync(overridePath)
  ? JSON.parse(readFileSync(overridePath, "utf8"))
  : {};
export const config = configSchema.parse({
  ...defaults,
  ...local,
  runner: { ...defaults.runner, ...local.runner },
  unblocked: { ...defaults.unblocked, ...local.unblocked },
  target: { ...defaults.target, ...local.target },
});
export function workerEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.TEACHER_SERVICE_TOKEN_FILE;
  delete env.TEACHER_SERVICE_ORIGIN;
  for (const key of Object.keys(env))
    if (/^(GIT_|GH_REPO$|NODE_OPTIONS$|CLAUDECODE$)/.test(key)) delete env[key];
  return {
    ...env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_NO_LAZY_FETCH: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_OPTIONAL_LOCKS: "0",
    GH_PROMPT_DISABLED: "1",
  };
}
