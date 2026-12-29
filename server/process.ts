import { spawn } from "node:child_process";
import { worker, workerEnv } from "./config";
export class CommandError extends Error {
  constructor(
    public kind:
      "missing" | "auth" | "timeout" | "cancelled" | "overflow" | "failed",
    message: string,
  ) {
    super(message);
  }
}
type Options = {
  cwd?: string;
  input?: string;
  signal?: AbortSignal;
  timeout?: number;
  limit?: number;
  allowNoMatch?: boolean;
  env?: NodeJS.ProcessEnv;
};
export async function command(
  bin: string,
  args: string[],
  opt: Options = {},
): Promise<string> {
  return (await commandBytes(bin, args, opt)).toString("utf8");
}
export async function commandBytes(
  bin: string,
  args: string[],
  opt: Options = {},
): Promise<Buffer> {
  opt.signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opt.cwd ?? worker,
      env: opt.env ?? workerEnv(),
      stdio: "pipe",
      detached: process.platform !== "win32",
      shell: false,
    });
    let out: Buffer[] = [],
      err: Buffer[] = [],
      size = 0,
      failure: CommandError | undefined;
    const kill = (sig: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        if (process.platform !== "win32") process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {}
    };
    let force: NodeJS.Timeout | undefined;
    function stop(reason: CommandError) {
      if (failure) return;
      failure = reason;
      kill("SIGTERM");
      force = setTimeout(() => kill("SIGKILL"), 300);
      force.unref();
    }
    const abort = () => stop(new CommandError("cancelled", "Turn cancelled."));
    opt.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(
      () => stop(new CommandError("timeout", "Command timed out.")),
      opt.timeout ?? 120000,
    );
    const collect = (dst: Buffer[]) => (buf: Buffer) => {
      size += buf.length;
      if (size > (opt.limit ?? 2_000_000))
        stop(
          new CommandError("overflow", "Command exceeded its output limit."),
        );
      else dst.push(buf);
    };
    child.stdout.on("data", collect(out));
    child.stderr.on("data", collect(err));
    child.stdin.on("error", () => {});
    child.stdin.end(opt.input);
    child.once("error", () => {
      failure = new CommandError("missing", "Executable unavailable.");
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      clearTimeout(force);
      opt.signal?.removeEventListener("abort", abort);
      if (failure) return reject(failure);
      if (code !== 0 && !(opt.allowNoMatch && code === 1 && !err.length)) {
        const auth =
          /not logged in|unauthorized|authentication failed|invalid api key|please run .*login|401/i.test(
            Buffer.concat([...err, ...out]).toString(),
          );
        return reject(
          new CommandError(
            auth ? "auth" : "failed",
            auth ? "CLI authentication required." : "Command failed.",
          ),
        );
      }
      resolve(Buffer.concat(out));
    });
  });
}
