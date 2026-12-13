import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { z } from "zod";
import { packSchema, parsePack } from "../server/pack-schema";

const [action, file, out] = process.argv.slice(2);
if (action === "init" && file) {
  const initial = parsePack({
    schemaVersion: 1,
    id: "demo",
    version: "1.0.0",
    repositories: [
      {
        id: "store",
        owner: "example",
        name: "Store",
        system: "Commerce",
        tracks: [
          {
            id: "checkout",
            title: "Checkout",
            description: "Trace an order from request to storage.",
            paths: ["src"],
            topics: ["Request validation", "Order persistence"],
          },
        ],
      },
    ],
  });
  writeFileSync(file, JSON.stringify(initial, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
} else if (action === "schema") {
  console.log(JSON.stringify(z.toJSONSchema(packSchema), null, 2));
} else {
  if (
    !file ||
    !["check", "install", "migrate"].includes(action) ||
    (action === "migrate" && !out)
  )
    throw Error(
      "Use init FILE, check FILE, install FILE, migrate FILE NEW_FILE or schema",
    );
  const pack = parsePack(JSON.parse(readFileSync(file, "utf8")));
  const json = JSON.stringify(pack, null, 2) + "\n";
  if (action === "migrate")
    writeFileSync(out, json, { flag: "wx", mode: 0o600 });
  if (action === "install") {
    const dest = new URL("../teacher.pack.local.json", import.meta.url);
    const temp = new URL(dest.href + "." + process.pid);
    writeFileSync(temp, json, { flag: "wx", mode: 0o600 });
    renameSync(temp, dest);
  }
  console.log(
    action,
    pack.id,
    pack.version,
    "schema",
    pack.schemaVersion,
    pack.repositories.length,
    "repositories",
    pack.repositories.flatMap((r) => r.tracks).length,
    "tracks",
  );
}
