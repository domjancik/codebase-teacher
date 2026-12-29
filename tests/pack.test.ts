import "./use-example";
import test from "node:test";
import assert from "node:assert/strict";
import { parsePack } from "../server/pack-schema";
import { attachCurriculum, course } from "../server/pack";
import type { LessonTarget } from "../shared/types";
import sample from "./example-pack.json";

test("seed migration preserves identity and topics, validates references and is idempotent", () => {
  const seed = {
    schemaVersion: 0,
    id: "sample",
    version: "1.0.0",
    repositories: [
      {
        id: "demo",
        owner: "example",
        system: "Shop",
        name: "Shop",
        tracks: [
          {
            id: "cart",
            title: "Cart",
            description: "Add an item",
            paths: ["cart"],
            outline: ["Add", "Total"],
          },
        ],
      },
    ],
  };
  const data = parsePack(seed);
  assert.deepEqual(data.repositories[0].tracks[0].topics, ["Add", "Total"]);
  assert.equal(data.schemaVersion, 1);
  assert.deepEqual(parsePack(data), data);
  assert.equal(seed.schemaVersion, 0);
  assert.throws(() => parsePack({ ...data, schemaVersion: 7 }), /Unsupported/);
  assert.throws(() => parsePack({ ...data, schemaVersion: undefined }));
  assert.throws(() => parsePack({ ...data, version: "latest" }));
  assert.throws(
    () =>
      parsePack({
        ...data,
        repositories: [...data.repositories, ...data.repositories],
      }),
    /Duplicate/,
  );
  assert.throws(
    () =>
      parsePack({
        ...data,
        relations: [{ repositories: ["demo", "missing"], keywords: ["test"] }],
      }),
    /Unknown repository/,
  );
  assert.throws(() => parsePack({ ...data, command: "test" }));
  const withSources = (investigate:unknown[],schemaVersion=1) => parsePack({
    ...data,repositories:[{...data.repositories[0],tracks:[{
      ...data.repositories[0].tracks[0],sources:{schemaVersion,investigate},
    }]}],
  });
  const rule={repository:"demo",paths:["cart"]};
  assert.deepEqual(withSources([rule]).repositories[0].tracks[0].sources?.investigate,[rule]);
  assert.throws(()=>withSources([rule,rule]),/Duplicate/);
  assert.throws(()=>withSources([{...rule,repository:"missing"}]),/Unknown repository/);
  assert.throws(()=>withSources([{...rule,paths:["../other"]}]));
  assert.throws(()=>withSources([{...rule,paths:[]}]));
  assert.throws(()=>withSources([],2));
  for (const unsafe of [
    "../bad",
    "src/../bad",
    ":(glob)*",
    "/absolute",
    "-x",
  ]) {
    seed.repositories[0].tracks[0].paths = [unsafe];
    assert.throws(() => parsePack(seed));
  }
  const invalid = structuredClone(sample);
  invalid.repositories[0].tracks[0].intro!.first.claims[0].evidence = ["gone"];
  assert.throws(() => parsePack(invalid), /Unknown passage/);
});

test("legacy curriculum upgrade checks remote identity and keeps prior snapshots", () => {
  const target = {
    repo: "github.com/other/demo-mono",
    track: { repositoryId: "demo-mono", trackId: "billing" },
  } as LessonTarget;
  attachCurriculum(target);
  assert.equal(target.track?.topics, undefined);
  target.repo = "github.com/sample-org/demo-mono";
  attachCurriculum(target);
  assert.deepEqual(target.track?.topics, ["Routes", "Storage"]);
  assert.deepEqual(target.track?.pack, { id: "demo", version: "1.0.0" });
  const old = {
    ...target.track!,
    topics: ["Original"],
    pack: { id: "demo", version: "0.9.0" },
  };
  target.track = old;
  attachCurriculum(target);
  assert.deepEqual(target.track.topics, ["Original"]);
  assert.equal(course(old), undefined);
});
