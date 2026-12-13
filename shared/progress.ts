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
  const covered = new Set(
    l.messages
      .filter(
        (m) =>
          m.role === "teacher" &&
          !m.failure &&
          !m.superseded &&
          m.evidence.length,
      )
      .flatMap((m) => m.coveredTopics ?? []),
  );
  const remaining = topics.filter((t) => !covered.has(t));
  return {
    topics,
    covered,
    count: topics.length - remaining.length,
    next: remaining[0],
  };
}
