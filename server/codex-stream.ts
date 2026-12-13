import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { config, worker, workerEnv } from "./config";
import { command, CommandError } from "./process";

export const disabledFeatures = [
  "shell_tool",
  "unified_exec",
  "plugins",
  "apps",
  "hooks",
  "multi_agent",
  "skill_search",
  "skill_mcp_dependency_install",
].flatMap((name) => ["--disable", name]);

// The app-server transport exposes message deltas. Disable configured MCP
// servers before starting it, and never approve tool or permission requests.
export async function streamCodex(
  bin: string,
  prompt: string,
  schema: object,
  signal: AbortSignal,
  delta: (text: string) => void,
) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(150000)]);
  const servers: { name: string }[] = JSON.parse(
    await command(
      bin,
      ["mcp", "list", "--disable", "plugins", "--disable", "apps", "--json"],
      { signal: deadline, timeout: 8000 },
    ),
  );
  if (servers.some((s) => !/^[\w-]+$/.test(s.name)))
    throw Error("Unsupported MCP name.");
  const proc = spawn(
    bin,
    [
      "app-server",
      ...disabledFeatures,
      "-c",
      'web_search="disabled"',
      "-c",
      "project_doc_max_bytes=0",
      ...servers.flatMap((s) => [
        "-c",
        "mcp_servers." + s.name + ".enabled=false",
      ]),
    ],
    {
      cwd: worker,
      env: workerEnv(),
      stdio: "pipe",
      detached: process.platform !== "win32",
    },
  );
  function terminate(signal: NodeJS.Signals) {
    if (!proc.pid || proc.exitCode !== null || proc.signalCode !== null) return;
    try {
      if (process.platform === "win32") proc.kill(signal);
      else process.kill(-proc.pid, signal);
    } catch {}
  }
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    terminate("SIGTERM");
    const force = setTimeout(() => terminate("SIGKILL"), 1000);
    force.unref();
    proc.once("exit", () => clearTimeout(force));
  };
  deadline.addEventListener("abort", stop, { once: true });
  proc.stderr.resume();
  proc.stdin.on("error", () => {});
  let bytes = 0;
  proc.stdout.on("data", (chunk) => {
    bytes += chunk.length;
    if (bytes > 4_000_000) {
      proc.stdout.destroy();
      stop();
    }
  });
  const lines = createInterface({ input: proc.stdout });
  const send = (id: number, method: string, params: object) =>
    proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
  const { codexModel, codexSpeed, codexEffort } = config.runner;
  let reply = "";
  const failure = () => {
    lines.close();
  };
  proc.on("error", failure);
  try {
    deadline.throwIfAborted();
    send(1, "initialize", {
      clientInfo: { name: "codebase_teacher", version: "1.0" },
    });
    for await (const line of lines) {
      deadline.throwIfAborted();
      const m = JSON.parse(line);
      if (m.error || (m.method && m.id != null))
        throw Error("Teaching stream unavailable.");
      if (m.id === 1) {
        proc.stdin.write('{"method":"initialized"}\n');
        send(4, "config/read", {});
      } else if (m.id === 4) {
        const configured: { enabled?: boolean }[] = Object.values(
          m.result.config.mcp_servers ?? {},
        );
        if (configured.some((server) => server.enabled !== false))
          throw Error("MCP isolation unavailable.");
        send(2, "thread/start", {
          cwd: worker,
          ephemeral: true,
          sandbox: "read-only",
          approvalPolicy: "never",
          model: codexModel,
          serviceTier: codexSpeed === "fast" ? "priority" : "default",
          baseInstructions:
            "Answer using the supplied evidence and JSON schema. Never call tools.",
        });
      } else if (m.id === 2) {
        send(3, "turn/start", {
          threadId: m.result.thread.id,
          input: [{ type: "text", text: prompt }],
          outputSchema: schema,
          effort: codexEffort,
        });
      } else if (m.method === "item/agentMessage/delta") {
        delta(m.params.delta);
      } else if (m.method === "item/started" || m.method === "item/completed") {
        const item = m.params.item;
        if (!["agentMessage", "userMessage", "reasoning"].includes(item.type))
          throw new CommandError(
            "failed",
            "Unexpected tool use in teaching pass.",
          );
        if (m.method === "item/completed" && item.type === "agentMessage")
          reply = item.text;
      } else if (m.method === "turn/completed") {
        if (m.params.turn.status !== "completed" || !reply)
          throw new CommandError(
            "failed",
            "Codex could not complete the turn. Check the configured model and account.",
          );
        return JSON.parse(reply);
      }
    }
    deadline.throwIfAborted();
    if (bytes > 4_000_000)
      throw new CommandError(
        "overflow",
        "Teaching stream exceeded the output limit.",
      );
    throw Error("Teaching stream closed.");
  } finally {
    lines.close();
    deadline.removeEventListener("abort", stop);
    stop();
  }
}
