// A stage points at a declaration or call in the pinned checkout. The text
// locates an excerpt across revisions. It never serves as evidence itself.
type Stage = [path: string, ...anchors: string[]];
const courses: Record<string, Stage[]> = {"demo-mono/order-lifecycle":[["modules/orders/src/intake.ts", "function intake"], ["modules/orders/src/dispatch.ts", "function dispatch"]]};

export function foundations(repository: string, track: string): Stage[] {
  return courses[repository + "/" + track] ?? [];
}
