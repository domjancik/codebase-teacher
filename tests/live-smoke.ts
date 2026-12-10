// This opt-in probe sends only the synthetic prompt below to each installed CLI.
import assert from "node:assert/strict";
import { runner } from "../server/runner";
for (const p of ["claude", "codex"] as const) {
  const adapter = runner(p);
  async function run(signal: AbortSignal) {
    let last = "";
    for await (const e of adapter.run(
      {
        prompt:
          'Synthetic diagnostic with no sources. Leave claims, edges, scenarios and assessments empty. Set unknowns to ["No source supplied"]. Use listening, code, and an empty question.',
      },
      signal,
    )) {
      last = e.type;
      if (e.type === "failed") throw Error(p + " failed: " + e.reason);
    }
    return last;
  }
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 800);
  try {
    assert.equal(await run(controller.signal), "cancelled");
    console.log(p, "cancelled");
  } finally {
    clearTimeout(timer);
  }
  assert.equal(await run(new AbortController().signal), "completed");
  console.log(p, "structured reply verified");
}
