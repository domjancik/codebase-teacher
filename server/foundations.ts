import type { LessonTarget } from "../shared/types";
import { course } from "./pack";

type Stage = [path: string, ...anchors: string[]];
export function foundations(
  repositoryId: string,
  trackId: string,
  pack?: NonNullable<LessonTarget["track"]>["pack"],
): Stage[] {
  return (
    course({ repositoryId, trackId, pack })?.stages?.map((s) => [
      s.path,
      ...s.anchors,
    ]) ?? []
  );
}
