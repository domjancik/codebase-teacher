import { spawn } from "node:child_process";
import { once } from "node:events";
import { build } from "vite";
// One loopback HTTP origin serves the API and the watched client bundle.
await build({ logLevel: "error" });
const watcher = await build({ logLevel: "error", build: { watch: {} } });
const api = spawn(
  process.execPath,
  ["--import", "tsx", "--watch", "server/index.ts"],
  { stdio: "inherit" },
);
const close = () => {
  api.kill();
  void watcher.close();
};
process.once("SIGINT", close);
process.once("SIGTERM", close);
const [code] = await once(api, "exit");
await watcher.close();
process.exitCode = code ?? 0;
