import type { Lesson } from "./types";

// Stable topic titles are stored with the reply that taught them. Adding a
// topic to a track leaves earlier evidence attached to the original topic.
export const outlines: Record<string, string[]> = {
  "architecture-fundamentals": [
    "Ownership",
    "Messaging"
  ],
  "deployment-model": [
    "PR builds",
    "From CI to demo-cd",
    "ArgoCD",
    "Deploy",
    "Test",
    "Approve",
    "Promote",
    "Autoscaling"
  ],
  "billing": [
    "Routes",
    "Storage"
  ],
  "order-lifecycle": [
    "Intake",
    "Dispatch"
  ],
  "application-shell": [
    "Dashboard boot",
    "Routing",
    "Layout"
  ]
};

export function lessonProgress(l: Lesson) {
  const track = l.target.track;
  if (l.target.mode !== "Explain" || (!track && !l.target.pr)) return;
  const topics = l.target.mergeBase || l.target.pr
    ? ["Scope of the change", "Changed behavior", "Tests and remaining risks"]
    : track && outlines[track.trackId];
  if (!topics) return;
  const checking = l.checks !== false;
  const covered = new Set<string>();
  const started = new Set<string>();
  const understood = new Set<string>();
  let active: string | undefined;
  let focus: string | undefined;
  let scene: string | undefined;
  for (const m of l.messages) {
    if (m.role !== "teacher" || m.failure || m.superseded || !m.evidence.length)
      continue;
    // A review or a new scene can change the discussion independently of the
    // first unfinished topic. Prefer the topic introduced at the end of a turn.
    const current = [...(m.coveredTopics ?? []), ...(m.startedTopics ?? [])]
      .filter(t => topics.includes(t));
    const topic = current.at(-1) ?? (m.understoodTopic && started.has(m.understoodTopic)
      ? m.understoodTopic : undefined);
    if (topic || m.sceneId) {
      focus = topic;
      scene = topic ? undefined : m.sceneId;
    }
    // Older lessons recorded delivery only. Keep that work visible as ongoing.
    if (m.understoodTopic && started.has(m.understoodTopic))
      understood.add(m.understoodTopic);
    for (const t of current) {
      started.add(t);
      if (!understood.has(t)) active = t;
    }
    for (const t of m.coveredTopics ?? []) {
      if (topics.includes(t)) covered.add(t);
    }
  }
  const complete = checking ? understood : covered;
  const remaining = topics.filter((t) => !complete.has(t));
  const inProgress = remaining.filter((t) => started.has(t));
  return {
    topics,
    focus: focus ?? (scene ? l.board.find(s => s.id === scene)?.title : undefined),
    checking,
    covered,
    complete,
    inProgress,
    count: topics.length - remaining.length,
    next: active && inProgress.includes(active) ? active : remaining[0],
  };
}

// Summarize the curriculum only after every item in its outline is complete.
export function learningSummary(l: Lesson, topics: string[]) {
  if (!l.target.mergeBase && l.target.track?.repositoryId === "demo-mono") {
    switch (l.target.track.trackId) {
      case "architecture-fundamentals":
        return "We traced how workspaces own their data and communicate across boundaries. We compared direct HTTP calls with events routed through Argo Events, then looked at when to use Temporal or Argo Workflows.";
      case "deployment-model":
        return "We followed a change from a PR build to production. We separated build selection from release versioning, traced how demo-cd and ArgoCD roll out images, and covered infrastructure ownership and autoscaling.";
    }
  }
  return "We covered " + new Intl.ListFormat("en").format(topics) + ".";
}
