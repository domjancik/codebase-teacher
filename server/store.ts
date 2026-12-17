import { local } from "./local-runtime";

export type { PracticeChange } from "./storage";

export const { principal } = local;
export const { save, load, history, beforeAnswer, restoreBeforeAnswer } =
  local.lessons;
export const { attempts, forget } = local.progress;
export const { asset, cachedBytes } = local.assets;
