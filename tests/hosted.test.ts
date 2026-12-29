import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { request } from "node:http";
import { once } from "node:events";
import { hostedOrigin } from "../server/standalone";
import { managedRunner, skill } from "../server/runner";

test("hosted requests use an explicit origin, including writes", async t => {
  const origin = "https://teacher.example.org";
  for (const bad of ["http://teacher.example.org", origin + "/api", origin + "/"])
    assert.throws(() => hostedOrigin(bad));
  const server = express().use(hostedOrigin(origin)).use((_req,res) => res.sendStatus(204)).listen(0,"127.0.0.1");
  t.after(() => { server.close(); });
  await once(server,"listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const { port } = address;
  function send(method:string, headers: Record<string,string> = {}) {
    return new Promise((resolve,reject) => {
      request({ hostname:"127.0.0.1", port, method, headers:{host:"teacher.example.org",...headers} }, res => {
        res.resume();
        resolve(res.statusCode);
      }).on("error",reject).end();
    });
  }
  assert.equal(await send("GET"),204);
  assert.equal(await send("POST",{origin}),204);
  assert.equal(await send("POST"),403);
  assert.equal(await send("POST",{origin:"https://other.example.org"}),403);
  assert.equal(await send("GET",{"sec-fetch-site":"cross-site"}),403);
  assert.equal(await send("GET",{host:"other.example.org","x-forwarded-host":"teacher.example.org"}),403);
});

test("managed transport uses the teaching schema and rejects malformed output without a CLI fallback", async () => {
  const controller = new AbortController();
  let received = false;
  const adapter = managedRunner(async (schema,prompt,signal) => {
    received = prompt === skill + "\n\nlesson" && signal === controller.signal && "properties" in schema;
    return {};
  });
  const types = [];
  for await (const event of adapter.run({prompt:"lesson"},controller.signal)) types.push(event.type);
  assert(received);
  assert.deepEqual(types,["started","progress","failed"]);
  controller.abort();
  received = false;
  for await (const event of adapter.run({prompt:"lesson"},controller.signal)) types.push(event.type);
  assert.equal(types.at(-1),"cancelled");
  assert(!received);
});
