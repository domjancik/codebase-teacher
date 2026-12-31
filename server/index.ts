import { FetchRequired } from "./pr-fetch";
import { requireOwner } from "./identity";
import { companionOrigin, shareProgress } from "./companion";
import { defaultVoice, speechVoices } from "../shared/speech-voices";
import { links, linksFor, pack, packs, packFor, remote } from "./pack";
import { fileURLToPath } from "node:url";
import {configExamples,configTarget} from "./config-examples";
import {configScene} from "../shared/config-examples";
import { memory, memoryScope } from "./memory";
import { forget } from "./store";
import { randomUUID } from "node:crypto";
import { speechCues } from "../shared/speech";
import { catalog } from "./catalog";
import { editRecap, recapCard } from "./recap";
import express from "express";
import { pipeline } from "node:stream/promises";
import { materialsFor,restorePositions,encodePositions } from "../shared/presentation";
import { z } from "zod";
import path from "node:path";
import { config, provider, root, targetInput } from "./config";
import { history, load, save } from "./store";
import {
  activeReply,
  authorize,
  cancel,
  events,
  exportCard,
  newLesson,
  publicState,
  publish,
  refresh,
  startTurn,
  resumeLesson,
  reopenInvestigation,
  isRunning as live,
  switchProvider,
} from "./lesson";
import { diagnostics } from "./doctor";
import { voiceAcknowledgment, connect, connectPlayback, hasLiveControl, recoverPlayback, closeVoice, previewSpeech, speechAudio } from "./voice";
import { secret } from "./git";
import { repositories, runtime, withRuntime, type Runtime, verifyLessonSources } from "./local-runtime";
import { standalone, hostedOrigin } from "./standalone";
export type SessionResolver = (request:express.Request) => Promise<Runtime | undefined>;

export function createApp(port:number, resolve?:SessionResolver, origin?:string) {
const app = express();
app.disable("x-powered-by");
if (origin !== undefined && !resolve) throw Error("Hosted mode requires a session resolver.");
app.use(origin === undefined ? standalone(port) : hostedOrigin(origin));
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'",
  });
  if (req.path.startsWith("/api")) {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && !req.is("application/json")) {
      res.sendStatus(415);
      return;
    }
  }
  next();
});
app.use(express.json({ limit: "96kb" }));
app.use((req, res, next) => {
  if (req.body && secret(JSON.stringify(req.body))) {
    if (res.headersSent || res.destroyed) return;
    res.status(400).json({ error: "Remove credentials from the request." });
    return;
  }
  next();
});
app.use("/api", async (req,res,next) => {
  const profile = resolve ? await resolve(req) : runtime();
  if (!profile || (resolve && !profile.checkout)) return res.sendStatus(401);
  res.locals.principal = profile.store.principal;
  res.locals.managed = !!profile.checkout;
  if (profile.checkout && /^\/voice\//i.test(req.path)) return res.sendStatus(403);
  if (profile.checkout && ["/diagnostics","/pull-requests"].includes(req.path.toLowerCase().replace(/\/+$/,"")))
    return res.sendStatus(403);
  withRuntime(profile,next);
});
app.get("/api/voice/preview/:voice", async (req, res) => {
  const voice = z.enum(speechVoices).parse(req.params.voice);
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  const chunks = await previewSpeech(voice, controller.signal);
  res.type("audio/mpeg").set("Accept-Ranges", "none");
  await pipeline(chunks, res, { signal: controller.signal });
});
app.post("/api/pull-requests", async (req,res) => {
  const {checkoutPath,state} = z.object({
    checkoutPath:z.string().trim().min(1), state:z.enum(["open","merged"]),
  }).strict().parse(req.body);
  try {
    res.json(await repositories.pulls(checkoutPath,state));
  } catch {
    res.status(503).json({error:"Couldn’t list PRs. Check the checkout and GitHub CLI sign-in, or enter a PR manually."});
  }
});
app.get("/api/catalog", async (_req, res) => {
  const library = await Promise.all([...packs.values()].map(async item=>({
    id:item.id, version:item.version, links:runtime().checkout ? {} : linksFor(item), ...(await catalog(undefined,item)),
  })));
  res.json({repositories:library[0]?.repositories ?? [],
    packs:library.filter(p=>p.repositories.length), managed:!!runtime().checkout});
});
app.get("/api/config", (_req, res) =>
  res.json({
    target: runtime().checkout ? {checkoutPath:null,baseRef:null,headRef:"HEAD",pr:null} : config.target,
    links: runtime().checkout ? {} : links,
    pack: pack && !runtime().checkout ? {id:pack.id, version:pack.version, schemaVersion:pack.schemaVersion} : null,
    provider: config.runner.provider,
    voice: !runtime().checkout && !!(companionOrigin() || process.env.OPENAI_API_KEY),
    microphone: !runtime().checkout && !!process.env.OPENAI_API_KEY,
    companion: !runtime().checkout && companionOrigin(),
  }),
);
app.get("/api/diagnostics", async (req, res) =>
  res.json(
    await diagnostics(true, provider.optional().parse(req.query.provider)),
  ),
);
app.get("/api/lessons", async (_req, res) => {
  const entries = await Promise.all(
    history().map(async (row) => {
      try {
        await verifyLessonSources(load(String(row.id)), false);
        return row;
      } catch {
        return null;
      }
    }),
  );
  res.json(entries.filter(Boolean));
});
app.post("/api/lessons", async (req, res) => {
  const v = z
    .object({
      target: targetInput,
      packId:z.string().optional(),
      fetchApproval: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      track: z
        .object({ packId: z.string().optional(), repositoryId: z.string(), trackId: z.string() })
        .strict()
        .optional(),
      mode: z.enum(["Explain", "Teach-back", "Align a feature"]),
      provider,
      audience: z.string().max(200).default("Developer"),
    })
    .parse(req.body);
  const resolveCheckout = runtime().checkout;
  if (resolveCheckout) {
    const selected = v.track?.packId ? packs.get(v.track.packId) : pack;
    const entry = selected?.repositories.find(r=>r.id===v.track?.repositoryId);
    const approved = entry && resolveCheckout(remote(entry));
    if (!approved || !entry?.tracks.some(t=>t.id===v.track?.trackId)) return res.sendStatus(403);
    if (!runtime().inference) return res.sendStatus(503);
    v.target.checkoutPath = approved;
  }
  const l = await newLesson(v.target, v.mode, v.provider, v.audience, v.track, v.fetchApproval, v.packId);
  startTurn(l.id, "", v.mode === "Explain" ? "explain" : "prepare");
  res.status(201).json(publicState(load(l.id)));
});
const router = express.Router({ mergeParams: true });
app.use("/api/lessons/:id", router);
router.use(async (req, res, next) => {
  const id = (req.params as { id: string }).id;
  const l = load(id);
  requireOwner(res.locals.principal, l.target);
  if (res.locals.managed && /^\/(voice|speech)(\/|$)/i.test(req.path)) return res.sendStatus(403);
  if (res.locals.managed && !runtime().inference && /^\/(turn|latest)\/*$/i.test(req.path)) return res.sendStatus(503);
  if (l.active && !live(l.id)) {
    l.active = null;
    l.state = "interrupted";
    publish(l, "recovered");
  }
  if (!["/cancel", "/voice/close"].includes(req.path)) {
    const controller = new AbortController();
    const onClose = () => controller.abort();
    res.once("close", onClose);
    try {
      const force = (req.method === "GET" && req.path === "/open") ||
        (req.method === "POST" && req.path === "/refresh");
      await authorize(req.path === "/resume" && l.investigation ? { ...l, investigation: { ...l.investigation, open: false } } : l, force, controller.signal);
      if (res.destroyed) return;
    } finally {
      res.off("close", onClose);
    }
  }
  res.locals.id = id;
  next();
});
router.post("/config-examples", async (req,res)=>{
  const lesson=load(res.locals.id);
  const scene=lesson.board.find(s=>s.id===req.body?.scene);
  if(!scene || !configScene(lesson,scene)) return res.json([]);
  const target=await configTarget(lesson);
  if(!target) return res.json([]);
  const examples=await configExamples(target,scene,packFor(lesson.target));
  if(examples.length && lesson.target.repo!==target.repo){
    const current=load(lesson.id);
    const saved=current.investigation?.pins.find(p=>p.repo===target.repo) ?? current.configPin;
    if(saved && saved.head!==target.head) return res.json([]);
    if(!saved){
      current.configPin=target;
      save(current);
    }
  }
  res.json(examples);
});
router.get(["/", "/open"], (_req, res) =>
  res.json(publicState(load(res.locals.id))),
);
router.get("/events", (req, res) => {
  const id = res.locals.id;
  res.set({
    "Content-Type": "text/event-stream",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  const send = (e: unknown) => res.write("data: " + JSON.stringify(e) + "\n\n");
  const l = load(id);
  send({
    type: "snapshot",
    sessionId: id,
    revision: l.target.head,
    seq: l.seq,
    turnId: l.active,
  });
  const profile = runtime();
  const allowed = () => {
    if (!profile.checkout) return true;
    try {
      const state = profile.store.lessons.load(id);
      return [state.target,...state.investigation?.pins ?? [],state.configPin]
        .every(pin=> !pin || profile.checkout!(pin.repo)===pin.checkout);
    } catch { return false; }
  };
  const notify = (event: unknown) => allowed() ? send(event) : res.end();
  const stream = events.on(id, notify);
  const pulse = setInterval(() => allowed() ? res.write(": alive\n\n") : res.end(), 15000);
  req.on("close", () => {
    stream.off(id, notify);
    clearInterval(pulse);
  });
});
router.post("/reports", async (_req,res)=>res.json(publicState(await reopenInvestigation(res.locals.id))));
router.post("/resume", (_req,res)=>res.json(publicState(resumeLesson(res.locals.id))));
const boardView = z
    .object({ scene: z.string(), step: z.string(), pinned: z.boolean(), positions:z.string().optional(), materials:z.array(z.string()).optional(), scenario:z.number().int().min(-1).optional(), stop:z.number().int().nonnegative().optional() });
function validateView(l: ReturnType<typeof load>, view: z.infer<typeof boardView>) {
  const scene = l.board.find((s) => s.id === view.scene);
  if (!scene?.steps.some((s) => s.id === view.step))
    throw Error("Unknown scene step.");
  if (view.materials) view.materials = materialsFor(l,view.materials);
  if(view.positions)view.positions=encodePositions(restorePositions(l.board,view.materials??[],view.positions),view.materials??[]);
  if (view.scenario !== undefined && view.scenario !== -1 && !scene.scenarios?.[view.scenario]?.steps.includes(view.step))
    throw Error("Unknown scenario step.");
  if (view.stop !== undefined && scene.flow?.[view.stop]?.claim !== scene.steps.findIndex(s=>s.id===view.step))
    throw Error("Unknown flow stop.");
  return view;
}
router.post("/turn", (req, res) => {
  const v = z
    .object({
      view: boardView.optional(),
      report: z.string().max(128).optional(),
      revises: z.string().uuid().optional(),
      scenario:z.number().int().min(-1).optional(),
      visibleScene: z.string().max(128).optional(),
      focus: z.object({scene:z.string(), step:z.string(), expand:z.boolean()}).optional(),
      text: z.string().trim().max(8000).default(""),
      action: z
        .enum(["investigate","answer", "explain", "hint", "skip", "research", "retry"])
        .default("answer"),
    })
    .parse(req.body);
  if (v.action === "answer" && !v.text) throw Error("Enter a complete answer.");
  res.json({
    turnId: startTurn(res.locals.id, v.text, v.action, undefined, v.revises, v.focus, v.visibleScene, v.scenario,
      v.view && validateView(load(res.locals.id), v.view), v.report),
  });
});
router.post("/view", (req, res) => {
  const l = load(res.locals.id);
  if(l.investigation?.open)throw Error("Resume the lesson first.");
  const view = validateView(l, boardView.parse(req.body));
  l.view = view;
  save(l);
  res.json({ ok: true });
});
router.post("/cancel", (req, res) => {
  const { turnId } = z.object({ turnId: z.string().uuid().optional() }).parse(req.body ?? {});
  if (!turnId || load(res.locals.id).active === turnId) cancel(res.locals.id);
  res.json({ ok: true });
});
function practiceSummary(l: ReturnType<typeof load>) {
  return memory(l).map(({id,topic,skill,due,lastRecall,recalls,result,path,at})=>
    ({id,topic,skill,due,lastRecall,recalls,result,path,at}));
}
router.get("/practice", (_req,res)=>res.json(practiceSummary(load(res.locals.id))));
router.post("/practice/snapshot", async (req, res) => {
  if (res.locals.managed || !companionOrigin()) return res.sendStatus(403);
  const { action } = z.strictObject({ action: z.enum(["save", "delete"]) }).parse(req.body);
  const lesson = load(res.locals.id);
  await shareProgress(lesson.id, action === "save" ? practiceSummary(lesson) : null);
  res.json({ ok: true });
});
router.post("/practice", (req,res)=>{
  const {id,action}=z.object({id:z.string(),action:z.enum(["review","forget"])}).parse(req.body);
  const lesson=load(res.locals.id);
  const item=memory(lesson).find(c=>c.id===id);
  if (!item) throw Error("This review is no longer available.");
  if (lesson.active) throw Error("Finish this turn before changing practice.");
  if (action==="forget") {
    forget(memoryScope(lesson),id);
    res.json(practiceSummary(lesson));
    return;
  }
  if (lesson.investigation?.open || lesson.state==="error") throw Error("Finish this turn before starting a review.");
  const turn=randomUUID();
  lesson.messages.push({id:turn,reviewId:item.id,role:"teacher",text:item.question,time:Date.now(),evidence:[]});
  lesson.state="prediction";
  publish(lesson,"completed",turn);
  res.json({ok:true});
});
router.post("/concepts", (req, res) => {
  const { messageId, cue, start, term, remove } = z.object({
    messageId: z.string().min(1),
    cue: z.number().int().nonnegative(),
    start: z.number().int().nonnegative(),
    term: z.string().trim().min(1).max(120),
    remove: z.boolean().optional(),
  }).strict().parse(req.body);
  const lesson = load(res.locals.id);
  const concepts = lesson.concepts ?? [];
  const index = concepts.findIndex(c => c.messageId === messageId && c.cue === cue && c.start === start && c.term === term);
  if (remove) {
    if (index >= 0) concepts.splice(index, 1);
  } else if (index < 0) {
    const message = [...publicState(lesson).messages, activeReply(lesson)].find(m => m?.id === messageId);
    const context = message?.role === "teacher" && !message.failure && speechCues(message.text)[cue];
    if (!context || context.slice(start, start + term.length) !== term) throw Error("Select a term in one teacher sentence.");
    concepts.unshift({ messageId, cue, start, term, context });
  }
  lesson.concepts = concepts;
  publish(lesson, "concepts");
  res.json(publicState(lesson));
});
router.post("/pace", (req, res) => {
  const settings = z.object({
    pace: z.enum(["slower", "comfortable", "faster"]).optional(),
    checks: z.boolean().optional(),
  }).strict().parse(req.body);
  const lesson = load(res.locals.id);
  Object.assign(lesson, settings);
  publish(lesson, "pace");
  res.json(publicState(lesson));
});
router.post("/provider", (req, res) =>
  res.json(
    publicState(
      switchProvider(res.locals.id, provider.parse(req.body.provider)),
    ),
  ),
);
router.post("/refresh", async (_req, res) => {
  res.json(publicState(await refresh(res.locals.id)));
});
router.post("/latest", async (_req, res) => {
  const l = load(res.locals.id);
  if (!l.latest) throw Error("Refresh the target first.");
  cancel(l.id);
  closeVoice(l.id);
  const n = await newLesson(
    l.target.input,
    l.target.mode,
    l.provider,
    l.target.audience,
    l.target.track?.trackId === "pull-request" ? undefined : l.target.track && {...l.target.track,packId:l.target.track.pack?.id},
    undefined, l.target.knowledgePack?.id,
  );
  startTurn(n.id, "", n.target.mode === "Explain" ? "explain" : "prepare");
  res.json(publicState(load(n.id)));
});
router.post("/recap", (req, res) => {
  const l = load(res.locals.id);
  l.card = recapCard(l);
  editRecap(l.card, req.body);
  publish(l, "recap");
  res.json(l.card);
});
router.get("/export", async (_req, res) =>
  res
    .attachment("lesson-card.json")
    .json(await exportCard(load(res.locals.id))),
);
router.post("/voice", async (req, res) => {
  const token = z.string().uuid().parse(req.body.token);
  const id = res.locals.id;
  if (req.body.listenOnly === true) {
    res.json(connectPlayback(id, token));
    return;
  }
  const sdp = z.string().min(20).max(64000).parse(req.body.sdp);
  res.json(await connect(load(id), sdp, token, req.body.recovering===true));
});
router.post("/voice/recover", (req,res)=>{
  res.json(recoverPlayback(res.locals.id,z.string().uuid().parse(req.body.token)));
});
router.post("/voice/acknowledgment", async (req, res) => {
  const { token, turn } = z.object({ token: z.string().uuid(), turn: z.string().uuid() }).parse(req.body);
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  const choice = await voiceAcknowledgment(load(res.locals.id), turn, token, controller.signal)
    .catch(() => undefined);
  if (!res.destroyed) res.json({ choice, live:hasLiveControl(res.locals.id, token) });
});
router.post("/voice/close", (req, res) => {
  closeVoice(res.locals.id, z.string().uuid().parse(req.body.token));
  res.json({ ok: true });
});
async function streamSpeech(req: express.Request, res: express.Response) {
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  const segmented = req.method === "GET";
  const chunks = await speechAudio(load(res.locals.id),
    z.string().parse(segmented ? req.params.messageId : req.body.messageId),
    controller.signal,
    segmented ? z.coerce.number().int().min(0).parse(req.params.cue) : undefined,
    segmented ? z.string().uuid().parse(req.query.session) : undefined,
    z.enum(speechVoices).default(defaultVoice).parse(segmented ? req.query.voice : req.body.voice),
  );
  res.type("audio/mpeg").set("Accept-Ranges", "none");
  await pipeline(chunks, res, { signal: controller.signal });
}
router.post("/speech", streamSpeech);
router.get("/speech/:messageId/:cue", streamSpeech);
app.use("/api", (_req, res) => res.sendStatus(404));
app.use(express.static(path.join(root, "dist")));
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (res.headersSent || res.destroyed) return;
    if (resolve) {
      const missing = err instanceof Error && err.message === "Lesson not found.";
      res.status(missing ? 404 : 403).json({error:missing ? "Lesson not found." : "Request unavailable for this profile."});
      return;
    }
    if (err instanceof FetchRequired) {
      res.status(409).json({error: err.message, fetchApproval: err.approval});
      return;
    }
    res.status(400).json({
      error:
        err instanceof z.ZodError
          ? "Invalid request fields."
          : err instanceof Error && !secret(err.message)
            ? err.message.slice(0, 300)
            : "Request failed.",
    });
  },
);
return app;
}

const port = Number(process.env.PORT || 4317);
if (process.argv[1] === fileURLToPath(import.meta.url))
createApp(port).listen(port, "127.0.0.1", () =>
  console.log("Codebase Teacher · http://127.0.0.1:" + port),
);
