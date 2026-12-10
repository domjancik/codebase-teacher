import { applyTrack } from "./catalog";
import type { TrackSelection } from "../shared/types";
import { boardScene } from "../shared/board-schema";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { config } from "./config";
import { pin, evidence, hash, verifyAccess, secret } from "./git";
import {
  runner,
  skill,
  output,
  jsonSchema,
  type Output,
  type TeachingRunner,
} from "./runner";
import { contextQuery } from "./context";
import {
  load,
  save,
  asset,
  cachedBytes,
  beforeAnswer,
  restoreBeforeAnswer,
} from "./store";
import type {
  BoardScene,
  Lesson,
  Mode,
  Provider,
  TargetInput,
  EvidenceRef,
  Step,
  TeacherTurn,
} from "../shared/types";
export const events = new EventEmitter();
events.setMaxListeners(0);
const jobs = new Map<string, { turn: string; controller: AbortController; phase: "retrieving" | "composing" }>();
export function question(l: Lesson) {
  const { mode, track, pr, repo } = l.target;
  if (mode === "Align a feature") {
    const scope = track ? " in " + track.title : "";
    return (
      "What are we trying to change" +
      scope +
      ", what should stay true, and how would we know it works?"
    );
  }
  if (pr) {
    const scope = track ? " in " + track.title : "";
    return (
      "Describe PR #" +
      pr.split("/").pop() +
      scope +
      " in your own words. What changes for the caller?"
    );
  }
  if (track)
    return (
      "Walk me through " +
      track.title +
      " in your own words. What starts the flow?"
    );
  return (
    "Describe " +
    repo.split("/").pop() +
    " in your own words. What changes for the caller?"
  );
}
function msg(
  l: Lesson,
  role: "teacher" | "learner",
  text: string,
  refs: string[] = [],
  id = randomUUID() as string,
) {
  l.messages.push({ id, role, text, evidence: refs, time: Date.now() });
}
export function publish(
  l: Lesson,
  type: string,
  turn: string | null = l.active,
) {
  l.seq++;
  save(l);
  events.emit(l.id, {
    type,
    sessionId: l.id,
    revision: l.target.head,
    turnId: turn,
    seq: l.seq,
  });
}
export async function newLesson(
  input: TargetInput,
  mode: Mode,
  provider: Provider,
  audience: string,
  selection?: TrackSelection,
) {
  const started = Date.now(),
    target = await pin(input, mode, audience);
  if (selection) await applyTrack(target, selection);
  const sources = await evidence(target);
  const primaryGuide =
    target.track?.source === "pinned-guides"
      ? target.track.paths[0]
      : undefined;
  if (primaryGuide && !sources.some((e) => e.path === primaryGuide))
    throw Error(
      "The primary guide is unavailable at the selected revision: " +
        primaryGuide,
    );
  if (selection && !sources.length)
    throw Error(
      "This track has no readable sources at the selected revision. Choose another track or ref.",
    );
  const l: Lesson = {
    id: randomUUID(),
    target,
    provider,
    seq: 0,
    evidence: sources,
    created: started,
    board: [],
    messages: [],
    model: null,
    active: null,
    context:
      target.track?.source === "pinned-guides" ? "Pinned guides" : "Code only",
    latest: null,
    state: "listening",
    metrics: {
      hits: 0,
      misses: 0,
      firstBoardMs: null,
      turnMs: null,
      transfer: null,
    },
    card: {
      version: 1,
      recap: "",
      checks: [],
      sources: [],
      decisions: [],
      shareStatus: "private",
    },
  };
  if (mode === "Explain") seedBoard(l);
  else msg(l, "teacher", question(l));
  publish(l, "created");
  return l;
}
function seedBoard(l: Lesson) {
  for (const e of l.evidence
    .filter((e) => e.kind !== "context")
    .sort((a, b) => Number(b.kind === "diff") - Number(a.kind === "diff"))
    .slice(0, 12)
    .reverse()) {
    const step = {
      id: "source-" + e.id,
      label: e.path,
      evidence: [e.id],
      claimIds: [],
    };
    addScene(l, {
      id: step.id,
      type: e.kind === "diff" ? "diff" : "code",
      title: e.path,
      evidence: [e.id],
      source: e.id,
      claimIds: [],
      steps: [step],
      revision: l.target.head,
      freshness: "current",
    });
  }
}
export function addScene(l: Lesson, scene: BoardScene) {
  boardScene.parse(scene);
  if (scene.revision !== l.target.head) throw Error("Scene revision mismatch.");
  if (scene.evidence.some((id) => !l.evidence.some((e) => e.id === id)))
    throw Error("Scene cites missing evidence.");
  const deps = scene.evidence.map((id) => {
    const e = l.evidence.find((x) => x.id === id)!;
    return {
      id,
      digest: e.digest,
      path: e.path,
      url: e.kind === "context" ? e.url : null,
      scope: e.scope,
    };
  });
  const { revision, freshness, ...payload } = scene;
  const key = {
    renderer: "board/1",
    schema: 1,
    repo: l.target.checkout,
    parameters: payload,
    deps,
  };
  const result = asset(
    key,
    {
      ...key,
      base: l.target.base,
      mergeBase: l.target.mergeBase,
      head: revision,
    },
    () => Buffer.from(JSON.stringify(payload)),
  );
  l.metrics[result.hit ? "hits" : "misses"]++;
  l.metrics.firstBoardMs ??= Date.now() - l.created;
  const next = boardScene.parse({
    ...JSON.parse(result.bytes.toString()),
    revision,
    freshness,
  });
  if (!l.view?.pinned)
    l.view = { scene: next.id, step: next.steps[0].id, pinned: false };
  l.board = [next, ...l.board.filter((s) => s.id !== scene.id)].slice(0, 32);
}
function goodSource(e: EvidenceRef, l: Lesson) {
  return (
    ["current", "historical"].includes(e.freshness) &&
    (e.kind === "context"
      ? Date.now() - Date.parse(e.retrieved) <
        config.unblocked.ttlMinutes * 60000
      : e.revision === l.target.head)
  );
}
const isDesignSource = (e: EvidenceRef) =>
  e.kind === "context" || /\.md$/i.test(e.path);

class MissingDesignSource extends Error {}

// Keep only the facts that can still be taught. Scene indexes and free-form
// metadata belonged to the original draft, so rebuild them from those facts.
function supportedExplanation(l: Lesson, draft: Output): Output | null {
  const claims = draft.claims.filter((c) => {
    if (c.kind !== "intended") return true;
    const sources = c.evidence.map((id) => l.evidence.find((e) => e.id === id));
    if (sources.some((e) => !e || !goodSource(e, l)))
      throw Error("Reply contains missing or unverified evidence.");
    return sources.some((e) => e && isDesignSource(e));
  });
  if (!claims.some((c) => c.kind !== "unresolved" && c.evidence.length))
    return null;
  const goal = l.target.pr
    ? "What the pull request changes"
    : "What the sources show";
  return {
    ...draft,
    claims,
    goal,
    title: goal,
    scene: "timeline",
    edges: [],
    scenarios: [],
    owners: [],
    invariants: [],
    unknowns: [...new Set([
      ...draft.unknowns,
      "The reason for the change is unverified from the cited sources.",
    ])],
  };
}
function continuationReply(draft: Output): Output {
  const credited = draft.assessments.find((a) => a.status === "supported") ?? draft.assessments[0];
  let feedback = credited?.feedback.trim() ?? "";
  if (!feedback || feedback.split(/\s+/).length > 25) {
    feedback = credited?.status === "supported"
      ? "Yes, that part matches the source."
      : "Let’s take that one step further.";
  }
  const question = draft.question.trim();
  const oneShortQuestion = question.endsWith("?") &&
    question.indexOf("?") === question.length - 1 && question.split(/\s+/).length <= 24;
  return {
    ...draft,
    assessments: credited ? [{ ...credited, feedback }] : [],
    question: oneShortQuestion ? question : "What happens next?",
    claims: [],
    edges: [],
    scenarios: [],
    next: "listening",
  };
}

export function validate(l: Lesson, out: Output, action: string): TeacherTurn {
  if (secret(JSON.stringify(out)))
    throw Error("Reply contains sensitive text.");
  const refs = (ids: string[]) =>
    ids.map((id) => {
      const e = l.evidence.find((e) => e.id === id);
      if (!e || !goodSource(e, l))
        throw Error("Reply contains missing or unverified evidence.");
      return e;
    });
  if (out.claims.length > 12 || out.assessments.length > 10)
    throw Error("Reply exceeded the lesson scope.");
  if (
    ["skip", "hint"].includes(action) &&
    (out.claims.length || out.assessments.length)
  )
    throw Error("A coaching prompt must keep the answer hidden.");
  if (out.next === "clarify" && out.claims.length)
    throw Error("Clarify the answer before offering an explanation.");
  if (out.question.split("?").length > 2)
    throw Error("Ask one question at a time.");
  for (const c of out.claims) {
    const es = refs(c.evidence);
    if (c.kind === "intended" && !es.some(isDesignSource))
      throw new MissingDesignSource("Intent needs a design source.");
    if (c.kind !== "unresolved" && !es.length)
      throw Error("Claim needs a source.");
    if (
      l.target.track?.source === "pinned-guides" &&
      (c.kind === "implemented" || c.kind === "observed")
    )
      throw Error(
        "The guides establish documented behavior. Implementation or runtime claims need separate evidence.",
      );
    if (c.kind === "implemented" && !es.some((e) => e.kind !== "context"))
      throw Error("Implementation needs pinned Git evidence.");
    if (c.kind === "observed" && !es.some((e) => e.observation))
      throw Error(
        "Observed behavior requires a source with environment and time window.",
      );
  }
  const assess = l.target.mode !== "Explain" && action === "answer";
  if (!assess && out.assessments.length)
    throw Error("Assessment was not requested.");
  if (out.assessments.filter((a) => a.status === "conflicting").length > 1)
    throw Error("Only one correction per turn.");
  for (const a of out.assessments) {
    const es = refs(a.evidence);
    if (a.status !== "not verifiable" && !es.length)
      throw Error("Assessment needs evidence.");
    if (
      a.status === "conflicting" &&
      (!es.some((e) => e.kind !== "context") ||
        out.next === "clarify" ||
        out.claims.some((c) => c.kind === "unresolved"))
    )
      throw Error("The correction needs an unambiguous pinned source.");
  }
  if (l.target.mode === "Explain" && action !== "steer" && out.question.trim())
    throw Error("Explain mode does not quiz.");
  if (
    out.next === "clarify" &&
    out.assessments.some((a) => a.status !== "not verifiable")
  )
    throw Error("Clarify the ambiguous answer before assessing it.");
  for (const a of out.assessments.filter((a) => a.status === "conflicting")) {
    if (
      !a.quote.trim() ||
      !refs(a.evidence).some(
        (e) => e.kind !== "context" && e.text.includes(a.quote.trim()),
      )
    )
      throw Error(
        "The correction needs a matching quotation at the pinned revision.",
      );
  }
  const parts = [
    ...out.assessments.map((a) => a.feedback),
    ...out.claims.map((c) => c.text),
    out.question,
  ].filter(Boolean);
  if (parts.join("\n\n").length > 4000)
    throw Error(
      "Teacher reply exceeds the spoken turn limit. Retry with a narrower question.",
    );
  if (!parts.length && action === "steer") parts.push("Okay, I’ll follow that direction.");
  if (!parts.length) throw Error("Empty lesson reply.");
  const steps: Step[] = out.claims
    .filter((c) => c.evidence.length)
    .map((c) => ({
      id: hash(c.text + c.evidence.join()).slice(0, 12),
      label: c.text,
      ...(c.node && { node: c.node }),
      kind: c.kind,
      evidence: c.evidence,
      claimIds: [hash(c.text).slice(0, 12)],
    }));
  const ids = [...new Set(steps.flatMap((s) => s.evidence))],
    base = {
      id: hash(out.scene + ids.join() + out.title).slice(0, 16),
      title: out.title || "Execution path",
      evidence: ids,
      steps,
      claimIds: steps.flatMap((s) => s.claimIds),
      revision: l.target.head,
      freshness: l.latest ? ("historical" as const) : ("current" as const),
    };
  const stepId = (index: number) => {
    if (!steps[index]) throw Error("Scene references an unknown step.");
    return steps[index].id;
  };
  const scenarios = out.scenarios
    .map((s) => ({ name: s.name, steps: s.steps.map(stepId) }))
    .filter((s) => s.steps.length);
  Object.assign(base, { scenarios });
  let board: BoardScene | null = null;
  if (steps.length) {
    if (out.scene === "code" || out.scene === "diff") {
      const e = l.evidence.find(
        (e) =>
          ids.includes(e.id) &&
          e.kind !== "context" &&
          (out.scene !== "diff" || e.kind === "diff"),
      );
      if (e) board = { ...base, type: out.scene, source: e.id };
      else board = { ...base, type: "timeline" };
    } else if (out.scene === "graph")
      board = {
        ...base,
        type: "graph",
        edges: out.edges.map((edge) => ({
          ...(edge.label && { label: edge.label }),
          from: stepId(edge.from),
          to: stepId(edge.to),
        })),
      };
    else board = { ...base, type: out.scene };
  }
  return {
    id: l.active ?? randomUUID(),
    reply: parts.join("\n\n"),
    assessments: out.assessments,
    board,
    next:
      out.coachingMove !== "invite continuation" &&
      out.next === "listening" &&
      assess &&
      out.question &&
      out.assessments.some(
        (a) => a.status === "conflicting" || a.status === "supported",
      )
        ? "prediction"
        : out.next,
  };
}
export function cancel(id: string) {
  const l = load(id),
    job = jobs.get(id);
  jobs.delete(id);
  job?.controller.abort();
  const old = l.active;
  l.active = null;
  publish(l, "cancelled", old);
}
export function switchProvider(id: string, p: Provider) {
  cancel(id);
  const l = load(id);
  l.provider = p;
  publish(l, "provider");
  return l;
}
export type Action =
  "answer" | "explain" | "hint" | "skip" | "research" | "retry" | "prepare";
export function startTurn(
  id: string,
  text: string,
  action: Action,
  adapter?: TeachingRunner,
  revises?: string,
) {
  if (secret(text)) throw Error("Remove the credential from this message.");
  if (revises) {
    const old = load(id)
      .messages.filter((m) => m.role === "learner" && !m.superseded)
      .at(-1);
    if (!old || old.id !== revises)
      throw Error("Only the latest complete answer can be revised.");
  }
  cancel(id);
  const l = load(id),
    turn = randomUUID(),
    controller = new AbortController();
  jobs.set(id, { turn, controller, phase: "retrieving" });
  l.active = turn;
  if (revises) {
    const index = l.messages.findIndex((m) => m.id === revises);
    for (const m of l.messages.slice(index)) m.superseded = true;
    restoreBeforeAnswer(l, revises);
  }
  if (text) {
    const answerId = randomUUID();
    if (action === "answer") beforeAnswer(l, answerId);
    msg(l, "learner", text, [], answerId);
  }

  publish(l, "started");
  const valid = () => jobs.get(id)?.turn === turn && !controller.signal.aborted;
  const started = Date.now();
  const task = async () => {
    try {
      await verifyAccess(l.target);
      if (!valid()) return;
      const privatePass = action === "prepare";
      const standingDirections = l.messages.filter(
        (m) => !m.superseded && m.updatedDirections !== undefined,
      ).at(-1)?.updatedDirections || "";
      const history = l.messages
        .filter((m) => !m.superseded)
        .slice(-16)
        .map(({ role, text }) => ({ role, text }));
      const lastLearnerText = history.filter((m) => m.role === "learner").at(-1)?.text || "";
      const gitQuery = text || lastLearnerText || l.target.track?.description || "";
      const utterance = text || (action === "retry" ? lastLearnerText : "");
      const steering = !!utterance && ["answer", "retry"].includes(action);
      const declineDiagram =
        /\b(?:no|skip|drop|avoid|without|stop|don['’]t (?:draw|make|show)(?: me)?)(?: the| a| any)? (?:diagrams?|flowcharts?|graphs?)\b/i.test(utterance);
      const diagram = !declineDiagram && !privatePass && ["explain", "answer", "retry"].includes(action) &&
        /\b(diagrams?|flowcharts?|erds?|visuali[sz]e|draw|sketch)\b/i.test(utterance);
      const query = gitQuery || "Walk through this change.";
      const link = query
        .match(/https:\/\/[^\s<>")]+/)?.[0]
        ?.replace(/[.,;]+$/, "");
      const knownUrl = link && !/[?#@]/.test(link) ? link : l.target.pr;
      const guides = l.target.track?.source === "pinned-guides";
      const seekContext =
        !guides &&
        (!!link ||
          action === "research" ||
          !l.model ||
          /\b(why|decision|ticket|design|intent)\b/i.test(query));
      const specificSymbols =
        query.match(
          /\b(?:[a-z]+[A-Z]\w*|[A-Za-z]+_[A-Za-z_]\w*|[A-Za-z]+\.[A-Za-z_]\w*)\b/g,
        ) ?? [];
      const needsGit = specificSymbols.some(
        (s) =>
          !l.evidence.some((e) => e.text.includes(s) || e.path.includes(s)),
      );
      let diagramSources: EvidenceRef[] = [];
      const refocus = steering && /\b(?:focus on|stay (?:with|on)|go back to|switch to|zoom in on|walk me through)\b/i.test(utterance);
      if (guides || seekContext || needsGit || diagram || refocus) {
        const fresh = await evidence(l.target, gitQuery);
        if (!valid()) return;
        if (diagram) diagramSources = fresh;
        const freshIds = new Set(fresh.map((e) => e.id));
        l.evidence = [...l.evidence.filter((e) => !freshIds.has(e.id)), ...fresh];
        if (seekContext)
          try {
            const context = await contextQuery(
              l.provider,
              query +
                " Repository " +
                l.target.repo +
                (l.target.track ? " · " + l.target.track.title : ""),
              knownUrl,
              controller.signal,
            );
            if (
              l.target.pr &&
              (action === "research" || l.target.mode === "Align a feature")
            )
              context.push(
                ...(await contextQuery(
                  l.provider,
                  query + " What decisions apply to " + l.target.pr + "?",
                  null,
                  controller.signal,
                )),
              );
            if (!valid()) return;
            l.evidence = Array.from(
              new Map(
                [...l.evidence, ...context].map((e) => [e.id, e]),
              ).values(),
            );
            l.context = context.length
              ? "Unblocked + Git"
              : "Code only · no cited context";
          } catch {
            if (!valid()) return;
            l.context = "Code only · Unblocked unavailable";
          }
      }
      const available = l.evidence.filter((e) => goodSource(e, l));
      let bundle = available.slice(-32);
      if (l.target.pr && !l.model && available.length > 32) {
        const covered = new Set<string>();
        const anchors = available.filter((e) => {
          if (e.kind === "context") return true;
          if (e.kind !== "diff" || covered.has(e.path)) return false;
          covered.add(e.path);
          return true;
        });
        bundle = [...new Set([...anchors, ...bundle])].slice(0, 32);
      }
      if (diagram) {
        const freshIds = new Set(diagramSources.map((e) => e.id));
        const fresh = available.filter((e) => freshIds.has(e.id));
        const declarations = fresh.filter((e) => /^\s*CREATE (?:TABLE|SCHEMA)\b/im.test(e.text) && e.kind === "code");
        bundle = [...new Set([...declarations, ...fresh, ...bundle])].slice(0, 32);
      }
      let requested =
        action === "retry"
          ? l.target.mode === "Explain"
            ? "explain"
            : "answer"
          : action;
      if (privatePass) requested = "explain";
      const coaching = l.target.mode === "Teach-back" && requested === "answer" && !diagram;
      const payload = {
        task: privatePass ? "Build the private reference model." : requested,
        mode: l.target.mode,
        audience: l.target.audience,
        standingDirections,
        ...(steering && { latestLearnerMessage: utterance,
          steering: "Apply the newest learner direction immediately, including an interruption. They may redirect the topic, pace, depth, format or level of help. For a direction alone, use direction and no assessments. Act on it in this reply; for hint only, ask one non-leading question and keep the solution private. A learner who both answers and steers can be assessed only on their factual answer. In Explain ask a coaching question only if the learner requests one. For an explicitly ongoing preference, return the complete updated set of standing directions in updatedDirections, including compatible prior preferences. For a one-off request or an ordinary answer, return null. To reset standing preferences, return an empty string. Directions govern teaching style and focus within the pinned lesson; repository claims still need evidence.",
        }),
        ...(coaching && { coaching: "For a correct partial explanation choose invite continuation. Acknowledge only what the learner actually said in one short assessment, leave claims empty, and ask one short, non-leading question about the immediate next step. A hesitation or omission does not indicate a misconception. Use check transfer after they finish the causal path; correct only a specific contradiction, and give requested help when they ask for it. Use clarify for ambiguous speech." }),
        repo: l.target.repo,
        learningTrack: l.target.track,
        ...(l.target.track && {
          objective: guides
            ? "Teach the model documented in the supplied pinned guides. Cite the relevant guide excerpts. Use intended for documented guidance. Leave live deployment state and undocumented implementation details unresolved."
            : "Teach the selected track objective using the supplied pinned sources. Call out missing links in the path.",
        }),
        revision: l.target.head,
        ...(l.target.pr && {
          pullRequest: l.target.pr,
          mergeBase: l.target.mergeBase,
        }),
        ...(diagram && {
          diagram: "Build a graph answering the latest learner request. Give each evidenced entity a short node name, describe it in the claim, and label each evidenced relationship with a short verb phrase. For a database diagram include the new schema and tables, distinguish containment, audit triggers and actual foreign keys, and cite the defining migration or model. Leave unsupported relationships out. Use short plain text and no markup.",
        }),
        priorModel: l.model,
        activeScene: l.view,
        history,
        evidence: bundle.map(
          ({
            id,
            kind,
            path,
            text,
            start,
            end,
            anchorRevision,
            observation,
          }) => ({
            id,
            kind,
            path,
            text,
            start,
            end,
            observation,
            side:
              anchorRevision && anchorRevision !== l.target.head
                ? "deleted from base"
                : "head or context",
          }),
        ),
        format:
          "Each sentence explaining a fact belongs in claims with evidence IDs. For every conflicting assessment copy a short exact supporting passage from its cited pinned excerpt into quote. For other assessments use an empty quote. Put assessments only in an answer to a learner in coaching modes. Leave questions empty in private model preparation and in Explain unless the learner requests a question or hint. A clarify turn asks only one clarifying question. No observed claims without runtime data. Use unknowns for missing evidence. For skip or hint, ask one non-leading question and leave claims and assessments empty. When a learner cites an unavailable ticket or decision, explicitly classify its intent as not verifiable, record the missing source in unknowns and ask for its link. Preserve unresolved decisions unless the learner and evidence establish agreement. Never quote private learner answers in claims. For a graph, edges use zero-based indexes into the evidenced claims. A scenario is an evidence-backed alternate path with indexes into those same steps. Otherwise use empty edges and scenarios. For a clarify turn return empty claims.",
      };
      const job = jobs.get(id);
      if (!job || !valid()) return;
      job.phase = "composing";
      publish(load(id), "phase", turn);
      const prompt = JSON.stringify(payload);
      let out: Output | undefined;
      const cacheable =
        !diagram &&
        !adapter &&
        (privatePass || action === "explain") &&
        !text &&
        !l.model &&
        !bundle.some((e) => e.kind === "context");
      const cacheKey = hash(
        JSON.stringify([
          "reference/2",
          hash(skill),
          jsonSchema(output),
          l.provider,
          l.target.checkout,
          payload,
        ]),
      );
      const prior = cacheable ? cachedBytes(cacheKey) : null;
      let accepted: TeacherTurn;
      let invitingContinuation = false;
      let directionOnly = false;
      let request = prompt;
      for (;;) {
        if (prior && request === prompt)
          out = output.parse(JSON.parse(prior.toString()));
        else {
          out = undefined;
          for await (const event of (adapter ?? runner(l.provider)).run(
            { prompt: request, diagram, coaching, steering },
            controller.signal,
          )) {
            if (!valid()) return;
            if (event.type === "failed") throw Error(event.reason);
            if (event.type === "completed") out = event.value;
          }
        }
        if (!valid()) return;
        if (!out) throw Error("The teacher stopped before replying. Retry this turn.");
        await authorize(l, l.evidence.some((e) => e.kind === "context"));
        if (!valid()) return;
        try {
          directionOnly = steering && (out.learnerIntent === "direction" || out.learnerIntent === "hint only");
          if (directionOnly) {
            out = { ...out, assessments: [] };
            if (out.learnerIntent === "hint only")
              out = continuationReply({ ...out, assessments: [] });
          }
          invitingContinuation = !directionOnly && coaching && out.coachingMove === "invite continuation" &&
            out.assessments.every((a) => a.status === "supported" || a.status === "incomplete");
          if (invitingContinuation) {
            out = continuationReply(out);
          }
          accepted = validate(l, out, directionOnly ? "steer" : requested);
          if (diagram && accepted.board?.type !== "graph")
            throw Error("The teacher could not build a diagram from the cited sources. Retry this turn.");
          break;
        } catch (error) {
          if (
            !(error instanceof MissingDesignSource) ||
            l.target.mode !== "Explain"
          )
            throw error;
          const supported = supportedExplanation(l, out);
          if (supported && !diagram) {
            out = supported;
            accepted = validate(l, out, directionOnly ? "steer" : requested);
            break;
          }
          if (request !== prompt) throw error;
          request = JSON.stringify({
            ...payload,
            correction: "The draft supplied only unsupported intent. Explain concrete changes visible in the cited code or diff as implemented claims. Put missing rationale in unknowns.",
          });
        }
      }
      if (cacheable && !prior)
        asset(
          cacheKey,
          {
            schema: 2,
            renderer: "reference/2",
            head: l.target.head,
            base: l.target.base,
            scope: l.target.checkout,
            sources: bundle.map((e) => ({ digest: e.digest, path: e.path })),
          },
          () => Buffer.from(JSON.stringify(out)),
        );
      const current = load(id);
      current.context = l.context;
      current.evidence = l.evidence;
      if (cacheable) current.metrics[prior ? "hits" : "misses"]++;
      if (!invitingContinuation && !directionOnly) current.model = {
        goal: out.goal,
        steps: out.claims,
        owners: out.owners,
        invariants: out.invariants,
        unknowns: out.unknowns,
      };
      if (!privatePass) {
        if (accepted.board) addScene(current, accepted.board);
        else if (!current.board.length && action === "explain")
          seedBoard(current);
        const ids = [
          ...new Set(
            [...out.claims, ...out.assessments].flatMap((c) => c.evidence),
          ),
        ];
        msg(current, "teacher", accepted.reply, ids, turn);
        current.messages.at(-1)!.assessments = out.assessments;
        if (steering && typeof out.updatedDirections === "string")
          current.messages.at(-1)!.updatedDirections = out.updatedDirections.trim();
        if (accepted.board?.type === "graph")
          current.messages.at(-1)!.sceneId = accepted.board.id;
        if (current.state === "prediction" && out.assessments.length)
          current.metrics.transfer = out.assessments.every(
            (a) => a.status === "supported",
          )
            ? "supported"
            : "open";
        current.state = accepted.next;
        if (out.claims.length) {
          current.card.recap = out.claims.map((c) => c.text).join("\n");
          current.card.sources = [
            ...new Set(out.claims.flatMap((c) => c.evidence)),
          ];
          current.card.version++;
        }
        if (!directionOnly) current.card.decisions = [
          ...new Set([...current.card.decisions, ...out.unknowns]),
        ].slice(-30);
        if (out.question && !current.card.checks.includes(out.question))
          current.card.checks.push(out.question);
      }
      current.metrics.turnMs = Date.now() - started;
      current.active = null;
      publish(current, "completed", turn);
    } catch (e) {
      if (valid()) {
        const current = load(id);
        current.active = null;
        current.state = "error";
        msg(
          current,
          "teacher",
          e instanceof Error ? e.message : "Turn failed.",
        );
        publish(current, "failed", turn);
      }
    } finally {
      if (valid()) jobs.delete(id);
    }
  };
  void task();
  return turn;
}
export async function refresh(id: string) {
  const l = load(id),
    next = await pin(l.target.input, l.target.mode, l.target.audience),
    current = load(id);
  current.latest =
    next.head !== l.target.head || next.base !== l.target.base
      ? next.head
      : null;
  for (const e of current.evidence)
    if (e.kind !== "context")
      e.freshness = current.latest ? "historical" : "current";
  for (const b of current.board)
    b.freshness = current.latest ? "historical" : "current";
  publish(current, "refresh");
  return current;
}
export function publicState(l: Lesson) {
  const hidden = l.target.mode !== "Explain" && !l.board.length;
  const { model, ...state } = l;
  const job = jobs.get(l.id);
  return {
    ...state,
    phase: job && l.active === job.turn ? job.phase : null,
    evidence: hidden ? [] : l.evidence,
    card: hidden
      ? { ...l.card, recap: "", sources: [], decisions: [] }
      : l.card,
  };
}
export async function authorize(l: Lesson, force = false) {
  await verifyAccess(l.target);
  const verified = new Map<string, string>();
  const pending = l.evidence.filter(
    (e) =>
      e.kind === "context" &&
      (force ||
        e.freshness !== "current" ||
        Date.now() - Date.parse(e.retrieved) >=
          config.unblocked.ttlMinutes * 60000),
  );
  for (const e of pending) {
    const selected = e.scope.split(":")[1];
    const retrieval =
      selected === "codex" || selected === "claude" ? selected : l.provider;
    let refreshed: EvidenceRef[];
    try {
      refreshed = await contextQuery(
        retrieval,
        "Verify source access",
        e.url,
        new AbortController().signal,
      );
    } catch {
      throw Error(
        "Unverified source access. Reconnect Unblocked or start a new code-only lesson.",
      );
    }
    if (!refreshed.some((r) => r.scope === e.scope && r.url === e.url))
      throw Error(
        "Unverified source access. Reconnect Unblocked or start a new code-only lesson.",
      );
    if (!refreshed.some((r) => r.url === e.url && r.digest === e.digest))
      throw Error(
        "Stale external evidence. Start a new lesson to rebuild its evidence.",
      );
    verified.set(e.id, new Date().toISOString());
  }
  if (verified.size) {
    const current = load(l.id);
    for (const e of current.evidence) {
      const time = verified.get(e.id);
      if (time) e.retrieved = time;
    }
    save(current);
  }
}
export async function exportCard(l: Lesson) {
  await verifyAccess(l.target);
  if (l.evidence.some((e) => e.kind === "context"))
    throw Error(
      "This lesson uses restricted organizational sources. Its recap stays private.",
    );
  const refs = l.card.sources
    .map((id) => l.evidence.find((e) => e.id === id))
    .filter((e) => !!e);
  return {
    modelVersion: l.card.version,
    subject: l.target.repo,
    learningTrack: l.target.track,
    revision: l.target.head,
    recap: l.card.recap,
    checks: l.card.checks,
    openDecisions: l.card.decisions,
    shareStatus: "private",
    sources: refs.map((e) => ({
      path: e.path,
      lines: [e.start, e.end],
      revision: e.anchorRevision ?? e.revision,
      link: e.url,
      digest: e.digest,
    })),
  };
}
export function isRunning(id: string) {
  return jobs.has(id);
}
