import { pathToFileURL } from "node:url";
import { config } from "./config";
import { command } from "./process";
import { contextQuery } from "./context";
import { pin } from "./git";
export async function diagnostics(
  deep = false,
  teachingProvider = config.runner.provider,
) {
  const runners = await Promise.all(
    (["codex", "claude"] as const).map(async (p) => {
      const bin = config.runner[p === "codex" ? "codexBin" : "claudeBin"];
      let version = "Missing",
        auth = "Unchecked";
      try {
        version = (await command(bin, ["--version"], { timeout: 6000 }))
          .trim()
          .slice(0, 90);
      } catch {
        return { provider: p, version, auth };
      }
      try {
        const s = await command(
          bin,
          p === "codex" ? ["login", "status"] : ["auth", "status"],
          { timeout: 7000 },
        );
        auth =
          p === "claude" && !JSON.parse(s).loggedIn
            ? "Sign in required"
            : "Signed in";
      } catch {
        auth = "Sign in required";
      }
      return { provider: p, version, auth };
    }),
  );
  let unblocked = "Unchecked";
  if (deep) {
    try {
      await contextQuery(
        teachingProvider,
        "Which documentation describes the connected repositories?",
        null,
        new AbortController().signal,
        true,
      );
      unblocked = "Read verified";
    } catch {
      unblocked =
        "Unavailable · check server name, transport and CLI authentication";
    }
  }
  let target = "Unset";
  if (config.target.checkoutPath) {
    try {
      target = (await pin(config.target, "Explain", "Developer")).head;
    } catch {
      target = "Cannot resolve configured refs";
    }
  }
  return {
    runners,
    codexModel: config.runner.codexModel,
    codexEffort: config.runner.codexEffort,
    codexSpeed: config.runner.codexSpeed,
    unblocked,
    via:
      config.unblocked.via === "active"
        ? teachingProvider
        : config.unblocked.via,
    target,
    voice: process.env.OPENAI_API_KEY ? "Key present" : "Key missing",
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await diagnostics(true), null, 2));
