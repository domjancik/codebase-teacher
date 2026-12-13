import type { Lesson, Message } from "./types";
import { lessonProgress } from "./progress";

export type TopicNote = { topic: string; text: string; sources: string[] };

function takeaway(text: string) {
  return text.trim().replace(/^(?:correct|exactly|right|yes|that's right)[.!,:]\s+/i, "")
    .replace(/\s+Let['’]s move on\.$/i, "").trim();
}

// Older lessons retained topic tags and message-level citations. A reply can
// confirm an answer in its first paragraph and introduce a new idea in its last.
function legacyNotes(m: Message): TopicNote[] {
  const topics = [...new Set([m.understoodTopic, ...(m.coveredTopics ?? []), ...(m.startedTopics ?? [])])];
  const paragraphs = m.text.split(/\n\s*\n/).map(takeaway)
    .filter(t => t && !t.endsWith("?") && !t.startsWith("**Congratulations"));
  return topics.flatMap(topic => {
    if (!topic) return [];
    const text = topic === m.understoodTopic ? paragraphs[0] : paragraphs.at(-1);
    return text ? [{topic, text, sources: m.evidence}] : [];
  });
}

export function topicNotes(l: Lesson) {
  const progress = lessonProgress(l);
  if (!progress) return [];
  const notes = new Map<string, TopicNote[]>();
  for (const m of l.messages) {
    if (m.role !== "teacher" || m.superseded || m.failure || !m.evidence.length) continue;
    for (const point of m.topicNotes ?? legacyNotes(m)) {
      const text = takeaway(point.text);
      if (!text || !point.sources.length || !progress.topics.includes(point.topic)) continue;
      // Keep an explanation alongside the latest example or confirmation.
      const recent = (notes.get(point.topic) ?? []).filter(n => n.text !== text);
      notes.set(point.topic, [...recent.slice(-1), {...point, text}]);
    }
  }
  return progress.topics.flatMap(topic => {
    const entries = notes.get(topic);
    if (!entries) return [];
    return [{
      topic,
      text: entries.map(n => n.text).join("\n\n"),
      sources: [...new Set(entries.flatMap(n => n.sources))],
    }];
  });
}
