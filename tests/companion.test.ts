import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { companionOrigin, narration, shareProgress } from "../server/companion";

test("companion uses a rotating credential and sends only selected review fields", async t => {
  const dir = mkdtempSync(tmpdir() + "/lesson-api-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + "/credential";
  process.env.TEACHER_SERVICE_TOKEN_FILE = file;
  process.env.TEACHER_SERVICE_ORIGIN = "http://example.org";
  assert.throws(companionOrigin);
  process.env.TEACHER_SERVICE_ORIGIN = "https://example.org";
  await assert.rejects(shareProgress("local", null), /credential/);
  const calls: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    calls.push(new Request(url, options));
    return new Response(null, { status: 204 });
  });
  writeFileSync(file, "a".repeat(24), { mode: 0o600 });
  const item = { id: "topic", recalls: 2, due: 123, path: "sample.ts", answer: "private" };
  await shareProgress("local", [item]);
  writeFileSync(file, "b".repeat(24));
  await shareProgress("local", null);
  await narration("hello", "coral", new AbortController().signal);
  const [save, remove, speech] = calls;
  assert.match(save.url, /^https:\/\/example.org\/v1\/progress\/[a-f0-9]{64}$/);
  const body = await save.json();
  assert.match(body.topics[0].id, /^[a-f0-9]{64}$/);
  assert.deepEqual(body, { version: 1, topics: [{ id: body.topics[0].id, recalls: 2, due: 123 }] });
  assert.equal(remove.method, "DELETE");
  assert.equal(remove.url, save.url);
  assert.equal(remove.body, null);
  assert.equal(save.headers.get("authorization"), "Bearer " + "a".repeat(24));
  assert.equal(speech.headers.get("authorization"), "Bearer " + "b".repeat(24));
  assert.deepEqual(await speech.json(), { input: "hello", voice: "coral" });
  assert(calls.every(c => c.redirect === "error"));
});
