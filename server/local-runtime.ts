import { data } from "./config";
import { openLocalStore } from "./sqlite-store";
import {
  localRepositories,
  verifyLessonSources as verify,
} from "./repositories";
import type { Lesson } from "../shared/types";

// One standalone process owns one profile. Never select an owner from a request.
export const local = openLocalStore(data);
export const repositories = localRepositories(local.principal);
export function verifyLessonSources(
  lesson: Lesson,
  includeReports: boolean,
  signal?: AbortSignal,
) {
  return verify(repositories, lesson, includeReports, signal);
}
