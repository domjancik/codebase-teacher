// Codex retains ownership of its remote MCP OAuth session. No inference turn runs here.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { command } from "./process";
import { config, worker, workerEnv } from "./config";
type ToolSpec = {
  inputSchema: { properties?: Record<string, { type?: string }> };
};
export type ReadTool = "context_get_urls" | "context_research";
export async function remoteRead(
  server: string,
  tool: ReadTool,
  argsFor: (spec: ToolSpec) => Record<string, unknown>,
  signal: AbortSignal,
) {
  const bin = config.runner.codexBin;
  const configured = JSON.parse(
    await command(bin, ["mcp", "list", "--json"], { signal, timeout: 8000 }),
  ) as { name: string }[];
  const flags = configured
    .filter((x) => x.name !== server)
    .flatMap((x) => [
      "-c",
      "mcp_servers." + JSON.stringify(x.name) + ".enabled=false",
    ]);
  const proc = spawn(
    bin,
    [
      "app-server",
      "--disable",
      "plugins",
      "--disable",
      "apps",
      "--disable",
      "hooks",
      ...flags,
    ],
    {
      cwd: worker,
      env: workerEnv(),
      stdio: "pipe",
      detached: process.platform !== "win32",
    },
  );
  const pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void }
  >();
  let seq = 0,
    bytes = 0;
  const fail = () => {
    for (const v of pending.values())
      v.reject(Error("Codex MCP connection unavailable."));
    pending.clear();
  };
  const stop = () => {
    fail();
    try {
      if (proc.pid && process.platform !== "win32")
        process.kill(-proc.pid, "SIGKILL");
      else proc.kill();
    } catch {}
  };
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
  deadline.addEventListener("abort", stop, { once: true });
  proc.on("error", fail);
  proc.on("exit", fail);
  proc.stdin.on("error", fail);
  proc.stderr.resume();
  const lines = createInterface({ input: proc.stdout });
  lines.on("line", (line) => {
    bytes += Buffer.byteLength(line);
    if (bytes > 3_000_000) {
      stop();
      return;
    }
    try {
      const m = JSON.parse(line),
        p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(Error("MCP command failed."));
      else p.resolve(m.result);
    } catch {}
  });
  function call(method: string, params: unknown): Promise<any> {
    deadline.throwIfAborted();
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }
  try {
    await call("initialize", {
      clientInfo: {
        name: "codebase_teacher",
        title: "Codebase Teacher",
        version: "1.0",
      },
      capabilities: { experimentalApi: true },
    });
    proc.stdin.write('{"method":"initialized"}\n');
    const t = await call("thread/start", {
      cwd: worker,
      ephemeral: true,
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    const params = {
      threadId: t.thread.id,
      serverName: server,
      detail: "toolsAndAuthOnly",
    };
    const status = await call("mcpServerStatus/list", params);
    const spec = status.data?.find((r: { name: string }) => r.name === server)
      ?.tools?.[tool];
    if (!spec) throw Error("Named read tool is unavailable.");
    return await call("mcpServer/tool/call", {
      server,
      threadId: t.thread.id,
      tool,
      arguments: argsFor(spec),
    });
  } finally {
    deadline.removeEventListener("abort", stop);
    lines.close();
    stop();
  }
}
