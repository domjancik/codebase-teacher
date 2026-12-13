import "./use-example";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { fixture } from "./fixture";
import { configExamples, snippet } from "../server/config-examples";
import type { BoardScene, LessonTarget } from "../shared/types";

test("deployment examples match each step to exact values from the pinned revision", async (t) => {
  const repo = fixture();
  t.after(() => rmSync(repo.dir, { recursive: true, force: true }));
  for (const env of ["prod", "dev"]) {
    const folder = repo.dir + "/regions/us-east-1/" + env + "/services/alerts";
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      folder + "/values.yaml",
      "image:\n  tag: main-12\n  pullPolicy: Always\nhpa:\n" +
        (env === "prod"
          ? "  enabled: true\n  maxReplicas: 6"
          : "  enabled: false") +
        "\nother: hidden\n",
    );
  }
  repo.git("add", ".");
  repo.git("commit", "-qm", "Pin values");
  const target = {
    repo: "github.com/sample-org/demo-cd",
    checkout: repo.dir,
    head: repo.git("rev-parse", "HEAD"),
  } as LessonTarget;
  writeFileSync(
    repo.dir + "/regions/us-east-1/dev/services/alerts/values.yaml",
    "image:\n  tag: local",
  );
  const scene = {
    title: "Alerts deployment",
    steps: [
      { id: "limit", label: "Raise the alerts maxReplicas in demo-cd." },
      { id: "tag", label: "Set the dev image tag for the PR." },
    ],
  } as BoardScene;
  const examples = await configExamples(target, scene);
  assert.deepEqual(
    examples.map((e) => [
      e.environment,
      e.stepIds,
      e.start + e.highlight,
      e.lines[e.highlight],
    ]),
    [
      ["prod", ["limit"], 6, "  maxReplicas: 6"],
      ["dev", ["limit"], 5, "  enabled: false"],
      ["dev", ["tag"], 2, "  tag: main-12"],
    ],
  );
  assert.deepEqual(examples[2].lines, ["image:", "  tag: main-12"]);
  assert.deepEqual(
    await configExamples({ ...target, repo: "unrelated" }, scene),
    [],
  );
  assert.deepEqual(
    await configExamples(target, { ...scene, title: "eu-west-1" }),
    [],
  );
});

test("config excerpts omit credentials, duplicate sections and unsupported structures", () => {
  assert.equal(
    snippet('image:\n  tag: main-1\npassword: "confidential"', "image"),
    undefined,
  );
  assert.equal(
    snippet("image:\n  tag: main-1\nimage:\n  tag: main-2", "image"),
    undefined,
  );
  assert.equal(snippet("image:\n  tag: !other secret", "image"), undefined);
});
