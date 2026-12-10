import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
export function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "teacher-fixture-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@localhost",
        "-C",
        dir,
        ...args,
      ],
      { encoding: "utf8" },
    ).trim();
  git("init", "-qb", "main");
  mkdirSync(path.join(dir, "src"));
  const file = path.join(dir, "src", "handler.ts");
  writeFileSync(
    file,
    "export async function handle(job, worker) {\n  await worker.write(job);\n  return { status: 200 };\n}\n",
  );
  git("add", ".");
  git("commit", "-qm", "Synchronous write");
  const base = git("rev-parse", "HEAD");
  writeFileSync(
    file,
    "export async function handle(job, queue) {\n  await queue.enqueue(job);\n  return { status: 202 };\n}\n",
  );
  writeFileSync(
    path.join(dir, "src", "worker.ts"),
    "export async function consume(job, storage) {\n  await storage.write(job);\n}\n",
  );
  writeFileSync(
    path.join(dir, "src", "handler.test.ts"),
    "it('returns accepted after enqueue', async () => {\n  expect(await handle(job, queue)).toEqual({ status: 202 });\n});\n",
  );
  git("add", ".");
  git("commit", "-qm", "Acknowledge after enqueue");
  const head = git("rev-parse", "HEAD");
  git("remote", "add", "origin", "git@github.com:fixture/dispatch.git");
  return {
    dir,
    git,
    base,
    head,
    input: { checkoutPath: dir, pr: null, baseRef: base, headRef: "HEAD" },
  };
}
