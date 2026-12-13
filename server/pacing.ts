import type { Lesson, EvidenceRef } from "../shared/types";
import type { Output } from "./runner";

export function pacing(lesson: Lesson, text: string) {
  const pace = lesson.pace ?? "comfortable";
  const detailed =
    /\b(in detail|show all|all steps|full detail|all at once|comprehensive|exhaustive|full (?:explanation|walkthrough)|deep dive|every step|all the details)\b/i.test(
      text,
    );
  const limits = { slower: 1, comfortable: 2, faster: 4 };
  const count = detailed ? Infinity : limits[pace];
  return {
    count,
    instructions: {
      pace,
      scope: detailed
        ? "Give the requested depth."
        : `Teach one idea, using at most ${count} short claims of about 25 words each. Stop and let the learner respond. Keep goals, future topics and background out of the answer.`,
      style:
        pace === "slower"
          ? "Use plain words and a single concrete example. Define new terms before using them."
          : pace === "faster"
            ? "Assume familiarity with the basics. Connect related steps concisely."
            : "Explain the purpose, then one concrete example. Keep the same example across turns.",
      feedback:
        "Respond to an attempt with specific feedback in the first cited claim. If partly correct, build on the correct part. If confused, simplify and revisit. Continue means advance the example. Always leave assessments empty.",
      checks:
        lesson.checks === false
          ? "Leave question empty."
          : "At a natural pause, ask ONE optional short prediction or recall question in question. Do not answer it yourself. Skip generic comprehension questions. If partly correct, invite the missing step.",
      visual:
        "Use flow for a real interaction, even when no diagram was requested. Show one ordered route of 2–5 stops across ownership boundaries. Each stop names the owner (workspace or system), component or responsibility (name), incoming communication type (via), and a short verb phrase (action). First via is start. Each claim index is zero-based and cites the claim establishing that stop AND its incoming connection. Multiple stops can reference one claim. Show a complete connected path, keeping prior boundaries when extending it. Never invent a connection. If unrelated, use []. Use scene timeline with empty edges and scenarios for a flow.",
    },
  };
}

// Keep the visible explanation, audio and scene on the same complete claims.
// A request for more detail lifts the default budget.
export function pacedReply(
  out: Output,
  count: number,
  checks: boolean,
): Output {
  const claims = out.claims.slice(0, count);
  const shorter = claims.length < out.claims.length;
  const flow = out.flow ?? [];
  const end = flow.findIndex(
    (s, i) =>
      !claims[s.claim]?.evidence.length || (s.via === "start") !== (i === 0),
  );
  const path = end < 0 ? flow : flow.slice(0, end);
  const showFlow = path.length >= 2 && claims.every((c) => c.evidence.length);
  return {
    ...out,
    claims,
    flow: showFlow ? path : [],
    question:
      checks &&
      !shorter &&
      out.question.trim().endsWith("?") &&
      out.question.split("?").length === 2 &&
      out.question.trim().split(/\s+/).length <= 25
        ? out.question
        : "",
    ...((shorter || showFlow) && {
      scene: "timeline" as const,
      edges: [],
      scenarios: [],
    }),
    ...(shorter && {
      unknowns: [],
      invariants: [],
      owners: [],
      goal: claims[0].text,
      title: "One step at a time",
    }),
  };
}

// A short worked example for the pinned guides. If either passage changes,
// the ordinary grounded teacher handles the revision.
export function architectureIntro(
  lesson: Lesson,
  sources: EvidenceRef[],
  text: string,
): Output | undefined {
  if (
    lesson.target.track?.trackId !== "architecture-fundamentals" ||
    lesson.target.track.source !== "pinned-guides"
  )
    return;
  const previous = lesson.messages.filter(
    (m) => !m.superseded && !m.failure && m.role === "teacher",
  );
  const first = !previous.length && !text;
  const next =
    previous.length === 1 &&
    lesson.board.find((s) => s.id === previous[0].sceneId)?.title ===
      "Who owns the next step?" &&
    /^(continue|next|go on)[.!]?$/i.test(text.trim());
  if (!first && !next) return;
  const guide = (path: string, ...quotes: string[]) =>
    sources.find(
      (e) =>
        e.kind === "guide" &&
        e.path === "docs/guides/" + path + ".md" &&
        quotes.every((q) => e.text.includes(q)),
    );
  const ownership = guide(
    "architecture-guidelines",
    "`modules/` own business behavior",
  );
  const bridge = guide(
    "communication-patterns",
    "an order event is published to RabbitMQ",
    "`demo-cd` infrastructure consumes it via Argo Events",
    "Argo then sends an HTTP request to the ingestion service",
    "onOrderCreated",
  );
  if (!ownership || !bridge) return;
  const claims: Output["claims"] = [
    {
      text: "A workspace owns a part of the business. For example, Orders announces a connection by publishing an event to RabbitMQ, the message broker.",
      kind: "intended",
      evidence: [ownership.id, bridge.id],
    },
    {
      text: "Argo Events picks up the event for demo-cd and sends an HTTP request to Shipping.",
      kind: "intended",
      evidence: [bridge.id],
    },
  ];
  const flow: Output["flow"] = [
    {
      owner: "orders",
      name: "Integration connected",
      via: "start",
      action: "Announce a connection",
      claim: 0,
    },
    {
      owner: "Messaging",
      name: "RabbitMQ",
      via: "event",
      action: "Receive the event",
      claim: 0,
    },
    {
      owner: "demo-cd",
      name: "Argo Events",
      via: "event",
      action: "Consume the event",
      claim: 1,
    },
    {
      owner: "orders",
      name: "Ingestion service",
      via: "HTTP",
      action: "Receive the request",
      claim: 1,
    },
  ];
  const slower = next && lesson.pace === "slower";
  if (next) {
    claims[0] = {
      text: "Orders publishes the event to RabbitMQ.",
      kind: "intended",
      evidence: [bridge.id],
    };
    if (slower) {
      claims.splice(0, 2, {
        text: "In demo-cd, Argo Events picks up the message that Orders sent to RabbitMQ.",
        kind: "intended",
        evidence: [bridge.id],
      });
      flow.pop();
      flow.forEach((s) => (s.claim = 0));
    }
  }
  return {
    claims: first ? claims.slice(0, 1) : claims,
    flow: first ? flow.slice(0, 2) : flow,
    title: first
      ? "Who owns the next step?"
      : "How the event crosses workspaces",
    goal: "Trace the boundary between publishing and delivery",
    owners: [],
    invariants: [],
    unknowns: [],
    question: first
      ? "Which workspace is responsible for announcing a new connection?"
      : slower
        ? "Which component picks up the message from RabbitMQ?"
        : "If the last step uses HTTP, does Orders have to wait for ingestion to finish?",
    scene: "timeline",
    next: "open",
    edges: [],
    assessments: [],
    scenarios: [],
  };
}
