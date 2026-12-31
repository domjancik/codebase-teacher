// Reuse the selected CLI's named stdio connection and the MCP service's own auth.
// The inference subprocess never receives an MCP tool or its credentials.
import { remoteRead, type ReadTool } from "./codex-mcp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { config, worker, workerEnv, type Provider } from "./config";
import { command } from "./process";
import { hash, secret } from "./git";
import type { EvidenceRef } from "../shared/types";
export async function contextQuery(
  provider: Provider,
  query: string,
  url: string | string[] | null,
  signal: AbortSignal,
  smoke = false,
): Promise<EvidenceRef[]> {
  const via =
    config.unblocked.via === "active" ? provider : config.unblocked.via;
  const name = config.unblocked.serverName;
  const tool: ReadTool = url ? "context_get_urls" : "context_research";
  function argumentsFor(spec: {
    inputSchema: { properties?: Record<string, unknown> };
  }) {
    const props = spec.inputSchema.properties ?? {},
      input: Record<string, unknown> = {};
    if (url && props.urls) {
      const urls = Array.isArray(url) ? url : [url];
      const schema = props.urls as { type?: string; maxItems?: number };
      const capacity = schema.type === "array" ? schema.maxItems ?? urls.length : 1;
      if (capacity < 1) throw Error("Invalid context URL schema.");
      if (urls.length > capacity) throw new SplitRead(capacity);
      input.urls = schema.type === "array" ? urls : urls[0];
    } else if (!url && props.query) {
      input.query = query;
      if (props.effort) input.effort = smoke ? "low" : "medium";
    } else throw Error("Unknown read tool schema.");
    return input;
  }
  let executable: string,
    args: string[],
    extra: Record<string, string> = {};
  if (via === "codex") {
    const record = JSON.parse(
      await command(config.runner.codexBin, ["mcp", "get", name, "--json"], {
        signal,
        timeout: 6000,
      }),
    );
    const t = record.transport;
    if (record.enabled === false) throw Error("Unblocked connection disabled.");
    if (t?.type === "streamable_http")
      return parse(await remoteRead(name, tool, argumentsFor, signal));
    if (t?.type !== "stdio") throw Error("Unsupported Unblocked transport.");
    executable = t.command;
    args = t.args ?? [];
    extra = t.env ?? {};
  } else {
    const record = await command(
      config.runner.claudeBin,
      ["mcp", "get", name],
      { signal, timeout: 9000 },
    );
    executable = record.match(/^\s*Command:[ \t]*(.+)$/m)?.[1].trim() ?? "";
    args = (record.match(/^\s*Args:[ \t]*(.*)$/m)?.[1] ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!executable || /Needs authentication/i.test(record))
      throw Error("Unblocked needs a working stdio connection.");
  }
  const env = { ...workerEnv(), ...extra } as Record<string, string>;
  delete env.OPENAI_API_KEY;
  delete env.TEACHER_SERVICE_TOKEN_FILE;
  delete env.TEACHER_SERVICE_ORIGIN;
  const transport = new StdioClientTransport({
    command: executable,
    args,
    env,
    cwd: worker,
    stderr: "ignore",
  });
  const client = new Client({ name: "codebase-teacher", version: "1.0.0" });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(25000)]);
  const abort = () => {
    void transport.close();
  };
  deadline.addEventListener("abort", abort, { once: true });
  try {
    deadline.throwIfAborted();
    await client.connect(transport);
    const list = await client.listTools({}, { signal: deadline });
    const spec = list.tools.find((t) => t.name === tool);
    if (!spec) throw Error("Read tool unavailable.");
    return parse(
      await client.callTool(
        { name: tool, arguments: argumentsFor(spec) },
        undefined,
        { signal: deadline },
      ),
    );
  } finally {
    deadline.removeEventListener("abort", abort);
    await client.close().catch(() => {});
  }
  function parse(result: Record<string, unknown>): EvidenceRef[] {
    if (result.isError || !Array.isArray(result.content))
      throw Error("Unblocked read failed.");
    const found: EvidenceRef[] = [];
    for (const item of result.content as { type: string; text?: string }[]) {
      if (item.type !== "text" || !item.text) continue;
      const raw = item.text.slice(0, 16000);
      if (secret(raw)) continue;
      if (
        /^(?:error|unauthorized|access denied|not found|authentication required)\b/i.test(
          raw.trim(),
        )
      )
        throw Error("Unblocked source unavailable.");
      // Keep each excerpt bound to its own returned URL.
      function collect(v: unknown) {
        if (!v || typeof v !== "object") return;
        const o = v as Record<string, unknown>,
          link = typeof o.url === "string" ? o.url : null;
        if (link && /^https:\/\//.test(link)) {
          const parsed = new URL(link);
          if (parsed.username || parsed.password || parsed.search) return;
          const text = [o.title, o.content, o.summary]
            .filter((t) => typeof t === "string")
            .join("\n")
            .slice(0, 4000);
          const meta = o.observation as
            { environment?: unknown; from?: unknown; to?: unknown } | undefined;
          const observation =
            meta &&
            typeof meta.environment === "string" &&
            typeof meta.from === "string" &&
            typeof meta.to === "string" &&
            Date.parse(meta.from) <= Date.parse(meta.to)
              ? { environment: meta.environment, from: meta.from, to: meta.to }
              : undefined;
          if (text)
            found.push({
              observation,
              id: hash(link + text).slice(0, 16),
              kind: "context",
              path: parsed.hostname,
              url: link,
              start: 0,
              end: 0,
              revision: null,
              digest: hash(text),
              retrieved: new Date().toISOString(),
              scope: "mcp:" + via + ":" + name,
              text,
              freshness: "current",
            });
        }
        for (const child of Object.values(o))
          if (typeof child === "object") collect(child);
      }
      try {
        const v = JSON.parse(item.text);
        if (!v.error) collect(v);
        else throw Error("Unblocked read failed.");
      } catch (e) {
        if (!(e instanceof SyntaxError))
          throw e; /* Unstructured responses have no verified source binding. */
      }
    }
    if (Array.isArray(url)) return found.filter(item => item.url && url.includes(item.url));
    return found.slice(0, 6);
  }
}

class SplitRead extends Error {
  constructor(readonly capacity: number) { super("Split URL read"); }
}

async function readSources(provider: Provider, urls: string[], signal: AbortSignal) {
  try {
    return await contextQuery(provider, "Verify source access", urls, signal);
  } catch (e) {
    if (!(e instanceof SplitRead)) throw e;
    const reads: Promise<EvidenceRef[]>[] = [];
    for (let i = 0; i < urls.length; i += e.capacity)
      reads.push(contextQuery(provider, "Verify source access", urls.slice(i, i + e.capacity), signal));
    return (await Promise.all(reads)).flat();
  }
}

type Verification = {
  controller: AbortController;
  result: Promise<EvidenceRef[]>;
  consumers: number;
};
const verifying = new Map<string, Verification>();

// Share only in-flight reads of the same scoped URLs. A cancelled lesson
// releases its own waiter. The last waiter also closes the MCP transport.
export async function verifySources(provider: Provider, scope: string, urls: string[], signal: AbortSignal) {
  signal.throwIfAborted();
  const key = JSON.stringify([provider, scope, urls]);
  let read = verifying.get(key);
  if (!read) {
    const controller = new AbortController();
    const result = readSources(provider, urls, controller.signal).finally(() => {
      if (verifying.get(key)?.controller === controller) verifying.delete(key);
    });
    read = { controller, result, consumers: 0 };
    verifying.set(key, read);
  }
  read.consumers++;
  let onAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([read.result, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
    if (!--read.consumers && verifying.get(key) === read) {
      verifying.delete(key);
      read.controller.abort();
    }
  }
}
