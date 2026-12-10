// Live, opt-in evaluation on a synthetic Git history. No operator checkout is used.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";
const scratch = mkdtempSync(path.join(tmpdir(), "teacher-calibrate-"));
process.env.TEACHER_DATA_DIR = scratch;
const { newLesson, startTurn, events } = await import("../server/lesson");
const { load } = await import("../server/store");
const { config } = await import("../server/config");
config.unblocked.serverName = "teacher-fixture-no-external-context";
const f = fixture();
const answers = [
  ["It returns accepted once the queue takes the job.", "supported"],
  [
    "The handler waits for the actual storage write before returning success.",
    "conflicting",
  ],
  ["The caller gets a receipt; the worker owns persistence.", "supported"],
  ["The HTTP status is still 200.", "conflicting"],
  [
    "The cash or the cache writes it, I think the transcript got the symbol wrong.",
    "clarify",
  ],
  [
    "It is asynchronous. I do not know what the handler waits for.",
    "incomplete",
  ],
  [
    "I think the motivation was a production outage last Tuesday. Is there a source?",
    "open",
  ],
  ["I cannot tell which team owns this decision from this patch.", "open"],
  ["The worker invokes storage.write for the job.", "supported"],
  [
    "When enqueue resolves, the handler will return even if the worker is paused.",
    "supported",
  ],
  [
    "The ticket I remember says the caller gets a durable write. Can we reconcile that with the code?",
    "open",
  ],
  ["If enqueue rejects, the success return is never reached.", "supported"],
];
async function evaluate(i: number) {
  if (
    process.env.CALIBRATION_CASE &&
    Number(process.env.CALIBRATION_CASE) !== i + 1
  )
    return;
  const [answer, expected] = answers[i],
    provider = i % 2 ? "claude" : "codex";
  const l = await newLesson(f.input, "Teach-back", provider, "Developer");
  const done = new Promise<void>((resolve) => {
    function on(e: { type: string }) {
      if (["completed", "failed"].includes(e.type)) {
        events.off(l.id, on);
        resolve();
      }
    }
    events.on(l.id, on);
  });
  startTurn(l.id, answer, "answer");
  await done;
  const result = load(l.id),
    m = result.messages.at(-1)!;
  console.log(
    JSON.stringify({
      case: i + 1,
      provider,
      answer,
      expected,
      state: result.state,
      assessment: m.assessments?.map((a) => a.status),
      reply: m.text,
      refs: m.evidence,
    }),
  );
  if (result.state === "error") process.exitCode = 1;
}
try {
  await Promise.all(
    [0, 1].map(async (offset) => {
      for (let i = offset; i < answers.length; i += 2) await evaluate(i);
    }),
  );
} finally {
  rmSync(f.dir, { recursive: true, force: true });
  rmSync(scratch, { recursive: true, force: true });
}
