import { flowStop } from "../shared/flow";
import { z } from "zod";
import { output, type Output } from "./runner";

const claim = output.shape.claims.element.extend({
  node: z.string().optional(),
  group: z.string().optional(),
  showSource:z.string().nullable().optional(),
  stop: z.number().int().optional(),
});
const prefix = z
  .object({
    learnerIntent: z.enum(["answer or question", "direction"]).optional(),
    coachingMove: z
      .enum(["give requested help", "correct", "check transfer"])
      .optional(),
    assessments: output.shape.assessments,
    flow: z.array(flowStop).optional(),
    claims: z.array(claim).min(1),
  })
  .strict();

// Only parse at the end of a complete claim object. Braces and escapes in
// Markdown strings must never turn a partial quotation into a source claim.
export function claimStream(
  steering: boolean,
  coaching: boolean,
  accept: (draft: Output) => void,
) {
  let json = "",
    depth = 0,
    quoted = false,
    escaped = false;
  return (delta: string) => {
    const start = json.length;
    json += delta;
    for (let i = start; i < json.length; i++) {
      const c = json[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') quoted = false;
        continue;
      }
      if (c === '"') quoted = true;
      if (c === "[" || c === "{") depth++;
      if (c === "]" || c === "}") depth--;
      if (c !== "}" || depth !== 2) continue;
      let value;
      try {
        value = JSON.parse(json.slice(0, i + 1) + "]}");
      } catch {
        continue;
      }
      const parsed = prefix.safeParse(value);
      if (!parsed.success) continue;
      const draft = parsed.data;
      if (
        (steering && !draft.learnerIntent) ||
        (coaching && !draft.coachingMove)
      )
        continue;
      if (draft.learnerIntent === "direction" && draft.assessments.length)
        continue;
      accept({
        ...draft,
        scene: "timeline",
        title: "",
        goal: "",
        question: "",
        next: "open",
        edges: [],
        scenarios: [],
        owners: [],
        invariants: [],
        unknowns: [],
      });
    }
  };
}
