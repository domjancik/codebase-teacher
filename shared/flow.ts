import { z } from "zod";

// Each stop refers to the claim that explains the incoming handoff.
// The first stop establishes the starting boundary.
export const flowStop = z
  .object({
    owner: z.string().trim().min(1),
    name: z.string().trim().min(1),
    via: z.enum([
      "start",
      "event",
      "HTTP",
      "queue",
      "call",
      "return",
      "read",
      "write",
      "decision",
      "workflow",
    ]),
    action: z.string().trim().min(1),
    claim: z.number().int().nonnegative(),
  })
  .strict();
export type FlowStop = z.infer<typeof flowStop>;
export type Pace = "slower" | "comfortable" | "faster";
