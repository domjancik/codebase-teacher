import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { get } from "node:http";
import { once } from "node:events";
import { fixture } from "./fixture";
test("HTTP rejects foreign origins, switches checkouts, reuses a validated model and resumes a private lesson", async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "teacher-http-")),
    f = fixture(),
    other = fixture();
  const bin = path.join(scratch, "codex-fixture");
  writeFileSync(
    bin,
    `#!/usr/bin/env node
if(process.argv[2]!=='exec')process.exit(1);
let data='';process.stdin.on('data',c=>data+=c);process.stdin.on('end',()=>{
 const p=JSON.parse(data.slice(data.lastIndexOf('\\n\\n{"task"')+2));
 const source=p.evidence.find(e=>e.kind==='code'&&e.path.endsWith('handler.ts'));
 const value={claims:[{text:'The handler awaits enqueue before returning 202.',kind:'implemented',evidence:[source.id]}],assessments:[],question:'',title:'Handler return',scene:'code',goal:'Accept the job',owners:['Handler'],invariants:[],unknowns:[],next:'listening',edges:[],scenarios:[]};
 console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(value)}}));
});`,
  );
  chmodSync(bin, 0o700);
  const cfg = path.join(scratch, "config.json");
  writeFileSync(cfg, JSON.stringify({ runner: { codexBin: bin } }));
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>((r) => listener.close(() => r()));
  const url = "http://127.0.0.1:" + port + "/api/";
  const proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    env: {
      ...process.env,
      TEACHER_DATA_DIR: scratch,
      TEACHER_CONFIG: cfg,
      PORT: String(port),
    },
    stdio: "ignore",
  });
  const done = once(proc, "exit");
  const post = (s: string, v: unknown) =>
    fetch(url + s, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(v),
    });
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(url + "config")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 75));
    }
    assert.ok(ready);
    assert.equal(
      (
        await fetch(url + "config", {
          headers: { Origin: "https://foreign.example" },
        })
      ).status,
      403,
    );
    assert.equal(
      await new Promise<number | undefined>((resolve, reject) => {
        get(url + "config", { headers: { Host: "foreign.example" } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        }).on("error", reject);
      }),
      403,
    );
    assert.equal(
      (await fetch(url + "lessons", { method: "POST", body: "plain" })).status,
      415,
    );
    async function open(target: typeof f.input) {
      const r = await post("lessons", {
        target,
        mode: "Explain",
        provider: "codex",
      });
      assert.equal(r.status, 201);
      const created = await r.json();
      for (let i = 0; i < 100; i++) {
        const state = await (await fetch(url + "lessons/" + created.id)).json();
        if (!state.active) {
          assert.notEqual(state.state, "error", state.messages.at(-1)?.text);
          return state;
        }
        await new Promise((r) => setTimeout(r, 60));
      }
      throw Error("Turn did not finish.");
    }
    const first = await open(f.input);
    assert.ok(first.board.length);
    const second = await open(f.input);
    assert.ok(second.metrics.hits > first.metrics.hits);
    assert.notEqual(second.id, first.id);
    const third = await open(other.input);
    assert.notEqual(third.target.checkout, first.target.checkout);
    const old = await (
      await fetch(url + "lessons/" + first.id + "/open")
    ).json();
    assert.equal(old.target.checkout, first.target.checkout);
    const edited = await post("lessons/" + first.id + "/recap", {
      version: old.card.version,
      recap: "Reviewed local recap",
      decisions: ["Confirm the owner"],
    });
    assert.ok(edited.ok);
    const card = await (
      await fetch(url + "lessons/" + first.id + "/export")
    ).json();
    assert.equal(card.recap, "Reviewed local recap");
    assert.deepEqual(card.openDecisions, ["Confirm the owner"]);
    assert.ok(card.sources.length);
  } finally {
    proc.kill();
    await done;
    for (const d of [scratch, f.dir, other.dir])
      rmSync(d, { recursive: true, force: true });
  }
});
