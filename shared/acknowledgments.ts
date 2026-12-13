// Only fixed, pre-rendered speech may play before a teaching turn is validated.
export const acknowledgments = {
  negative: "You’re leaning toward no.",
  positive: "You’re leaning toward yes.",
  automation: "You’re thinking of automation.",
  partial: "I see where you’re going.",
  attempt: "I’m following.",
  unsure: "Let’s work through it.",
  simplify: "Let’s slow it down.",
  example: "Let’s take an example.",
  advance: "Let’s keep going.",
  question: "Let’s unpack that.",
  research: "Let me check.",
  lookup: "Looking into that.",
  quiet: "",
} as const;
export type Acknowledgment = keyof typeof acknowledgments;

export function isAcknowledgment(value: unknown): value is Acknowledgment {
  return typeof value === "string" && Object.hasOwn(acknowledgments, value);
}

export function clipPath(choice: Acknowledgment) {
  const name =
    choice === "lookup"
      ? "looking-into-that"
      : choice === "research"
        ? "let-me-check"
        : choice;
  return "/voice/" + name + ".mp3";
}

// Keep the acknowledgment deadline independent of network latency.
export function fallbackChoice(
  previous: string,
  input: string,
): Acknowledgment {
  const words = input
    .toLowerCase()
    .replace(/[’']/g, "")
    .trim()
    .replace(/[.!]+$/, "");
  if (!words) return "quiet";
  if (/^(continue|go on|next|keep going)$/.test(words)) return "advance";
  if (/\b(example|illustrate)\b/.test(words)) return "example";
  if (/\b(slower|more simply|simplify|slow down)\b/.test(words))
    return "simplify";
  if (/\b(look up|check the|verify|find the|search for)\b/.test(words))
    return "research";
  if (/^(i dont know|no idea|im stuck|not sure|im not sure)$/.test(words))
    return "unsure";
  if (words.endsWith("?")) return "question";
  if (previous.trim().endsWith("?")) {
    if (/^(no|nope|i dont think so|probably not|i think not)$/.test(words))
      return "negative";
    if (/^(yes|yep|yeah|i think so|probably yes)$/.test(words))
      return "positive";
    if (/\b(automated|automation|automatic)\b/.test(words)) return "automation";
    return words.split(/\s+/).length <= 5 ? "partial" : "attempt";
  }
  return "attempt";
}
