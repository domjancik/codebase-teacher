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
  if (l.target.mode !== "Explain" || !track) return;
  const topics = l.target.mergeBase
    ? ["Scope of the change", "Changed behavior", "Tests and remaining risks"]
    : outlines[track.trackId];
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
