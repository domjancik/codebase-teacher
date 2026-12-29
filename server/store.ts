import { runtime } from "./local-runtime";
import type { LessonStore, ProgressStore, AssetStore } from "./storage";

export type { PracticeChange } from "./storage";
export const save: LessonStore["save"] = (...args) =>
  runtime().store.lessons.save(...args);
export const load: LessonStore["load"] = (id) =>
  runtime().store.lessons.load(id);
export const history = () => runtime().store.lessons.history();
export const beforeAnswer: LessonStore["beforeAnswer"] = (...args) =>
  runtime().store.lessons.beforeAnswer(...args);
export const restoreBeforeAnswer: LessonStore["restoreBeforeAnswer"] = (
  ...args
) => runtime().store.lessons.restoreBeforeAnswer(...args);
export const attempts: ProgressStore["attempts"] = (scope) =>
  runtime().store.progress.attempts(scope);
export const forget: ProgressStore["forget"] = (...args) =>
  runtime().store.progress.forget(...args);
export const asset: AssetStore["asset"] = (...args) =>
  runtime().store.assets.asset(...args);
export const cachedBytes: AssetStore["cachedBytes"] = (key) =>
  runtime().store.assets.cachedBytes(key);
