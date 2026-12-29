import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fixture } from "./fixture";

test("a trusted session selects the learner, grants and pack for every request", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "profiles-"));
  const a = fixture(),
    b = fixture();
  t.after(() => {
    for (const dir of [root, a.dir, b.dir])
      rmSync(dir, { recursive: true, force: true });
  });
  b.git(
    "remote",
    "set-url",
    "origin",
    "https://github.com/fixture/archive.git",
  );
  const primary = "github.com/fixture/dispatch",
    peer = "github.com/fixture/archive";
  const files = ["first", "second"].map((id, i) => {
    const filename = path.join(root, id + ".json");
    writeFileSync(
      filename,
      JSON.stringify({
        schemaVersion: 1,
        id,
        version: "1.0.0",
        repositories: [
          {
            id: "dispatch",
            owner: "fixture",
            name: "Dispatch",
            system: "Orders",
            tracks: [
              {
                id: "flow",
                title: id,
                description: "Queue",
                paths: [i ? "src/worker.ts" : "src/handler.ts"],
                sources: {
                  schemaVersion: 1,
                  investigate: [
                    { repository: "dispatch", paths: ["src/handler.ts"] },
                  ],
                },
              },
            ],
          },
          {
            id: "archive",
            owner: "fixture",
            name: "Archive",
            system: "Orders",
            tracks: [],
          },
        ],
      }),
    );
    return filename;
  });
  process.env.TEACHER_PACK = files[0];
  process.env.TEACHER_PACKS = JSON.stringify(files.slice(1));
  process.env.TEACHER_DATA_DIR = path.join(root, "default");
  const { openProfile, withRuntime } = await import("../server/local-runtime");
  const { createApp } = await import("../server/index");
  const { newLesson, events, publish, isRunning } = await import(
    "../server/lesson"
  );
  const { asset, cachedBytes, history, save } = await import("../server/store");
  const { investigate } = await import("../server/investigation");

  const { loadPacks } = await import("../server/pack");
  assert.throws(() => loadPacks([files[0], files[0]]), /Duplicate/);
  const grants = new Map([
    [primary, realpathSync(a.dir)],
    [peer, realpathSync(b.dir)],
  ]);
  const alice = openProfile(
    root,
    { workspaceId: "one", userId: "alex" },
    (id) => grants.get(id),
  );
  const bob = openProfile(
    root,
    { workspaceId: "one", userId: "blair" },
    (id) => (id === primary ? grants.get(id) : undefined),
  );
  const other = openProfile(
    root,
    { workspaceId: "two", userId: "alex" },
    (id) => grants.get(id),
  );
  t.after(() => {
    for (const p of [alice, bob, other]) p.store.close();
  });
  const input = {
    ...a.input,
    checkoutPath: realpathSync(a.dir),
    baseRef: null,
  };
  const [first, second] = await Promise.all(
    [alice, bob].map((profile, i) =>
      withRuntime(profile, async () => {
        const l = await newLesson(input, "Explain", "codex", "Developer", {
          packId: i ? "first" : "second",
          repositoryId: "dispatch",
          trackId: "flow",
        });
        assert.deepEqual(
          history().map((row) => row.id),
          [l.id],
        );
        assert.equal(cachedBytes("same"), null);
        asset("same", {}, () => Buffer.from(String(i)));
        return l;
      }),
    ),
  );
  assert.equal(first.target.track?.pack?.id, "second");
  assert.ok(first.evidence.every((e) => e.path === "src/worker.ts"));
  assert.equal(second.target.track?.pack?.id, "first");
  assert.equal(
    withRuntime(alice, () => cachedBytes("same")?.toString()),
    "0",
  );
  assert.equal(
    withRuntime(bob, () => cachedBytes("same")?.toString()),
    "1",
  );
  assert.deepEqual(withRuntime(other, history), []);
  assert.throws(() => withRuntime(bob, () => save(first)), /not found/);
  let leaked = false;
  withRuntime(bob, () =>
    events.on(first.id, () => {
      leaked = true;
    }),
  );
  withRuntime(alice, () => publish(first, "snapshot"));
  assert.equal(leaked, false);
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const url = "http://127.0.0.1:" + addr.port + "/api/";
  // Synthetic session resolver exists only inside this test.
  server.on(
    "request",
    createApp(addr.port, async (req) =>
      req.headers.cookie === "a"
        ? alice
        : req.headers.cookie === "b"
          ? bob
          : undefined,
    ),
  );
  function get(cookie: string, route: string, body?: object) {
    return fetch(url + route, {
      headers: { cookie, "Content-Type": "application/json" },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(3000),
    });
  }
  const prefix = "lessons/" + first.id;
  assert.equal((await get("", "lessons")).status, 401);
  assert.equal((await get("b", "diagnostics")).status, 403);
  assert.equal(
    (
      await get("b", "lessons", {
        target: input,
        mode: "Explain",
        provider: "codex",
      })
    ).status,
    403,
  );
  assert.equal((await get("a", "catalog")).status, 200);
  assert.deepEqual(
    (await (await get("a", "catalog")).json()).packs.map(
      (p: { id: string }) => p.id,
    ),
    ["first", "second"],
  );
  assert.equal((await get("a", prefix + "/open")).status, 200);
  for (const endpoint of [
    "",
    "/events",
    "/export",
    "/speech/message/0",
    "/practice",
    "/cancel",
    "/voice/close",
    "/turn",
    "/reports",
  ]) {
    const body = ["/cancel", "/voice/close", "/turn", "/reports"].includes(
      endpoint,
    )
      ? { userId: "alex" }
      : undefined;
    const r = await get("b", prefix + endpoint, body);
    assert.equal(r.ok, false, endpoint);
    assert.equal((await r.json()).error, "Lesson not found.");
  }
  const pin = await alice.source.pin(
    { ...b.input, baseRef: null },
    "Explain",
    "Developer",
  );
  first.investigation = {
    open: true,
    pins: [first.target],
    missing: [],
    reports: [],
    messages: [
      {
        role: "learner",
        text: "Check archive and worker",
        time: 0,
        evidence: [],
        id: "q",
      },
    ],
  };
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  alice.inference = {
    teacher() {
      return {
        async *run() {
          await ready;
          yield { type: "failed" as const, reason: "Fixture stopped" };
        },
      };
    },
    async investigate(_provider, _schema, prompt) {
      const p = JSON.parse(prompt.split("\n").at(-1)!);
      assert.ok(
        p.evidence.length &&
          p.evidence.every(
            (s: { path: string }) => s.path === "src/handler.ts",
          ),
      );
      calls++;
      return {
        title: "Queue",
        findings: [],
        unknowns: ["Deferred delivery"],
        searches: ["storage.write"],
      };
    },
  };
  const response = await get("a", "lessons", {
    target: { ...input, baseRef: null, checkoutPath: "/untrusted" },
    track: { packId: "second", repositoryId: "dispatch", trackId: "flow" },
    mode: "Explain",
    provider: "codex",
  });
  assert.equal(response.status, 201);
  const running = await response.json();
  assert.equal(running.target.checkout, input.checkoutPath);
  assert.equal(
    withRuntime(alice, () => isRunning(running.id)),
    true,
  );
  assert.equal(
    withRuntime(bob, () => isRunning(running.id)),
    false,
  );
  assert.equal(
    (await get("b", "lessons/" + running.id + "/cancel", {})).status,
    404,
  );
  assert.equal(
    withRuntime(alice, () => isRunning(running.id)),
    true,
  );
  assert.ok((await get("a", "lessons/" + running.id + "/cancel", {})).ok);
  release();
  const result = await withRuntime(alice, () =>
    investigate(first, "check", new AbortController().signal, () => {}),
  );
  assert.equal(calls, 2);
  assert.ok(result.unknowns.some((u) => u.includes("policy")));
  assert.equal(first.investigation.pins.length, 1);
  first.investigation.open = false;
  first.investigation.pins.push(pin);
  withRuntime(alice, () => save(first));
  assert.equal((await get("a", prefix + "/open")).status, 200);
  grants.delete(peer);
  const visible = await (await get("a", "lessons")).json();
  assert.deepEqual(
    visible.map((r: { id: string }) => r.id),
    [running.id],
  );
  for (const endpoint of ["/open", "/events", "/export", "/speech/message/0"])
    assert.equal((await get("a", prefix + endpoint)).ok, false);
  assert.equal((await get("b", "lessons/" + second.id)).status, 200);
});
