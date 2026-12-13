import "./use-example";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture } from "./fixture";

test("first demo-mono tracks teach the guides at the requested commit, including later sections", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "teacher-guide-track-")),
    repo = fixture();
  process.env.TEACHER_DATA_DIR = path.join(dir, "data");
  process.env.TEACHER_CONFIG = path.join(dir, "config.json");
  try {
    const { catalog } = await import("../server/catalog");
    const { newLesson } = await import("../server/lesson");
    const { evidence } = await import("../server/git");
    repo.git(
      "remote",
      "set-url",
      "origin",
      "https://github.com/Sample-org/demo-mono.git",
    );
    symlinkSync(repo.dir, path.join(dir, "demo-mono"));
    const guides = path.join(repo.dir, "docs", "guides");
    mkdirSync(guides, { recursive: true });
    for (const g of [
      "architecture-guidelines",
      "deployment",
      "release-workflows",
    ])
      writeFileSync(
        path.join(guides, g + ".md"),
        "# Guide\n" +
          "Intro line.\n".repeat(76) +
          "## Promotion\nAt this revision the release needs approval.\n",
      );
    repo.git("add", "docs");
    repo.git("commit", "-qm", "Pinned guide model");
    const head = repo.git("rev-parse", "HEAD");
    const tracks = (await catalog(dir)).repositories[0].tracks;
    assert.deepEqual(
      tracks.slice(0, 2).map((t) => t.title),
      ["Architecture fundamentals", "Deployment model"],
    );
    repo.git("rm", "docs/guides/deployment.md");
    repo.git("commit", "-qm", "Remove deployment guide");
    writeFileSync(
      path.join(guides, "architecture-guidelines.md"),
      "Local draft only",
    );
    for (const track of tracks.slice(0, 2)) {
      const selection = { repositoryId: "demo-mono", trackId: track.id };
      const lesson = await newLesson(
        { ...repo.input, headRef: head },
        "Explain",
        "codex",
        "Developer",
        selection,
      );
      assert.equal(lesson.context, "Pinned guides");
      const refs = await evidence(lesson.target, "Explain promotion");
      assert.ok(
        refs.some((e) => e.start === 78 && e.text.includes("needs approval")),
      );
      assert.ok(
        refs.every(
          (e) =>
            e.kind === "guide" &&
            e.revision === head &&
            e.url?.includes("/blob/" + head + "/docs/guides/") &&
            !e.text.includes("Local draft"),
        ),
      );
    }
    await assert.rejects(
      newLesson(
        { ...repo.input, baseRef: head, headRef: "HEAD" },
        "Explain",
        "codex",
        "Developer",
        { repositoryId: "demo-mono", trackId: "deployment-model" },
      ),
      /primary guide is unavailable/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(repo.dir, { recursive: true, force: true });
  }
});
