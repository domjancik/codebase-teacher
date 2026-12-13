import "./use-example";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  chmodSync,
  mkdirSync,
  symlinkSync,
  copyFileSync,
} from "node:fs";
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
 const value={...(p.checklist && {introduced:null,understanding:null,coverage:[{topic:p.checklist.next,claim:0}]}),...(p.pacing && {flow:[]}),...(p.steering && {learnerIntent:"answer or question",updatedDirections:null,demonstration:null}),claims:[{...(p.materialsRule&&{showSource:null}),text:'The handler awaits enqueue before returning 202.',kind:'implemented',evidence:[source.id]}],assessments:[],question:'',title:'Handler return',scene:'code',goal:'Accept the job',owners:['Handler'],invariants:[],unknowns:[],next:'listening',edges:[],scenarios:[]};
 if(p.latestLearnerMessage==='The handler waits for enqueue.') value.demonstration={
   topic:'Handler response',skill:'The handler waits for enqueue before returning 202.',question:'What happens before the handler returns?',
   learnerQuote:p.latestLearnerMessage,sourceQuote:'await queue.enqueue(job)',evidenceId:source.id,previousId:p.reviewing||null,result:'recalled'
 };
 if(p.learningMemory&&!p.latestLearnerMessage)value.title='Continue from '+p.learningMemory.skills[0].topic;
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
      TEACHER_CHECKOUT_ROOT: scratch,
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
    async function open(
      target: typeof f.input,
      track?: { repositoryId: string; trackId: string },
    ) {
      const r = await post("lessons", {
        target,
        track,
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
    const pinned=first.board[0];
    const view={scene:pinned.id,step:pinned.steps[0].id,pinned:true,
      materials:["source:"+pinned.evidence[0],"scene:"+pinned.id],positions:pinned.id+":0:0"};
    const endpoint="lessons/"+first.id;
    const invalidVoice = await post(endpoint + "/speech", { messageId: first.messages[0].id, voice: "unknown" });
    assert.equal(invalidVoice.status, 400);
    assert.equal((await invalidVoice.json()).error, "Invalid request fields.");
    assert.ok((await post(endpoint+"/view",{...view,materials:[...view.materials,"source:other"]})).ok);
    assert.deepEqual((await (await fetch(url+endpoint)).json()).view,view);
    assert.equal((await post(endpoint+"/view",{...view,scenario:93})).status,400);
    assert.equal((await post(endpoint+"/view",{...view,stop:47})).status,400);
    const conceptPath = "lessons/" + first.id + "/concepts";
    const key = {messageId:first.messages.at(-1).id, cue:0, start:19, term:"enqueue"};
    assert.equal((await post(conceptPath, {...key, term:"invented"})).status, 400);
    assert.equal((await post(conceptPath, {...key, cue:5})).status, 400);
    assert.ok((await post(conceptPath, key)).ok);
    assert.ok((await post(conceptPath, key)).ok);
    const pacePath = "lessons/" + first.id + "/pace";
    assert.equal((await post(pacePath, {pace:"turbo"})).status, 400);
    assert.ok((await post(pacePath, {pace:"slower", checks:false})).ok);
    const second = await open(f.input);
    assert.ok(second.metrics.hits > first.metrics.hits);
    assert.notEqual(second.id, first.id);
    const third = await open(other.input);
    assert.notEqual(third.target.checkout, first.target.checkout);
    const old = await (
      await fetch(url + "lessons/" + first.id + "/open")
    ).json();
    assert.equal(old.target.checkout, first.target.checkout);
    assert.deepEqual(old.concepts, [{...key, context:"The handler awaits enqueue before returning 202."}]);
    assert.equal(second.concepts, undefined);
    assert.deepEqual((await (await post(conceptPath,{...key,remove:true})).json()).concepts, []);
    assert.equal(old.pace, "slower");
    assert.equal(old.checks, false);
    assert.equal(second.checks, undefined);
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
    const practice = "lessons/" + first.id + "/practice";
    async function answer(text:string, revises?:string) {
      const result = await post("lessons/" + first.id + "/turn", {action:"answer", text, revises});
      assert.ok(result.ok);
      for(let i=0;i<120;i++){
        const state=await (await fetch(url+"lessons/"+first.id)).json();
        if(!state.active){
          assert.notEqual(state.state,"error",state.messages.at(-1)?.text);
          return state.messages.at(-2).id;
        }
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      throw Error("Answer timed out");
    }
    const proof = "The handler waits for enqueue.";
    const answerId=await answer(proof);
    const items=await (await fetch(url+practice)).json();
    assert.equal(items.length,1);
    assert.equal(items[0].recalls,1);
    assert.equal(items[0].due-items[0].lastRecall,86400000);
    const returning=await open(f.input);
    assert.equal(returning.board[0].title,"Continue from Handler response");
    await answer("Not sure.",answerId);
    assert.deepEqual(await (await fetch(url+practice)).json(),[]);
    await answer(proof);
    const review={action:"review",id:items[0].id};
    assert.ok((await post(practice,review)).ok);
    const reviewed=await (await fetch(url+"lessons/"+first.id)).json();
    assert.equal(reviewed.messages.at(-1).text,"What happens before the handler returns?");
    await answer(proof);
    assert.equal((await (await fetch(url+practice)).json())[0].recalls,2);
    assert.deepEqual(await (await post(practice,{...review,action:"forget"})).json(),[]);
    assert.equal((await post(practice,review)).status,400);
    // The picker posts the catalog IDs alongside the user's pinned target.
    const scope = "modules/billing/src/routes";
    mkdirSync(path.join(other.dir, scope), { recursive: true });
    copyFileSync(
      path.join(other.dir, "src/handler.ts"),
      path.join(other.dir, scope, "handler.ts"),
    );
    other.git("add", scope);
    other.git("commit", "-qm", "Add scoped fixture");
    other.git(
      "remote",
      "set-url",
      "origin",
      "https://github.com/Sample-org/demo-mono.git",
    );
    symlinkSync(other.dir, path.join(scratch, "demo-mono"));
    const entry = (await (await fetch(url + "catalog")).json()).repositories[0];
    const track = { repositoryId: entry.id, trackId: entry.tracks[0].id };
    const focused = await open(other.input, track);
    assert.deepEqual(focused.messages.at(-1).coveredTopics, ["Scope of the change"]);
    assert.equal(focused.target.track.title, "Billing routes and storage");
    assert.ok(
      focused.evidence.every((e: { path: string }) =>
        e.path.startsWith(scope + "/"),
      ),
    );
    other.git("commit", "--allow-empty", "-qm", "Advance branch");
    assert.ok(
      (await (await post("lessons/" + focused.id + "/refresh", {})).json())
        .latest,
    );
    const latest = await (
      await post("lessons/" + focused.id + "/latest", {})
    ).json();
    assert.notEqual(latest.target.head, focused.target.head);
    assert.deepEqual(latest.target.track, focused.target.track);
  } finally {
    proc.kill();
    await done;
    for (const d of [scratch, f.dir, other.dir])
      rmSync(d, { recursive: true, force: true });
  }
});
