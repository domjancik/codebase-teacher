import type { Lesson } from "../shared/types";
import type { Attempt } from "./memory";

export type PracticeChange =
  | { remove: string }
  | { scope: string; attempt: Attempt };

// Each store is bound to one workspace and learner at construction time.
export interface LessonStore {
  save(lesson: Lesson, practice?: PracticeChange): void;
  load(id: string): Lesson;
  history(): {
    id: string;
    repo: string;
    head: string;
    mode: string;
    trackTitle: string | null;
  }[];
  beforeAnswer(lesson: Lesson, id: string): void;
  restoreBeforeAnswer(lesson: Lesson, id: string): void;
}

export interface ProgressStore {
  attempts(scope: string): Attempt[];
  forget(scope: string, id: string): void;
}

export interface AssetStore {
  asset(
    key: unknown,
    manifest: unknown,
    render: () => Buffer,
  ): { bytes: Buffer; hit: boolean };
  cachedBytes(key: string): Buffer | null;
}
