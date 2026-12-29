import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { data } from "./config";
import { ownerId, type Principal } from "./identity";
import { openLocalStore } from "./sqlite-store";
import {
  localRepositories,
  verifyLessonSources as verify,
  type RepositorySource,
} from "./repositories";
import type { TeachingRunner } from "./runner";
import type { Provider, Lesson } from "../shared/types";
import type { LessonStore, ProgressStore, AssetStore } from "./storage";

export type Runtime = {
  store: {
    principal: Principal;
    lessons: LessonStore;
    progress: ProgressStore;
    assets: AssetStore;
  };
  source: RepositorySource;
  inference?: {
    teacher(provider: Provider): TeachingRunner;
    investigate(
      provider: Provider,
      schema: object,
      prompt: string,
      signal: AbortSignal,
    ): Promise<unknown>;
  };
  // A trusted adapter resolves the current grant to a canonical checkout.
  checkout?: (remote: string) => string | undefined;
};

const scope = new AsyncLocalStorage<Runtime>();
let standalone: Runtime | undefined;
export function runtime(): Runtime {
  const bound = scope.getStore();
  if (bound) return bound;
  if (!standalone) {
    const store = openLocalStore(data);
    standalone = { store, source: localRepositories(store.principal) };
  }
  return standalone;
}
export function withRuntime<T>(profile: Runtime, task: () => T) {
  return scope.run(profile, task);
}

// A resolver must reuse the same runtime across requests for a learner.
export function openProfile(
  root: string,
  principal: Principal,
  checkout: NonNullable<Runtime["checkout"]>,
  inference?: Runtime["inference"],
) {
  if (!principal.userId.trim() || !principal.workspaceId.trim())
    throw Error("Missing profile identity.");
  const directory = path.join(root, ownerId(principal));
  mkdirSync(path.join(directory, "blobs"), { recursive: true, mode: 0o700 });
  const store = openLocalStore(directory, principal);
  return {
    store,
    checkout,
    inference,
    source: localRepositories(store.principal, checkout),
  };
}

export function scoped<T extends object>(create: () => T) {
  const instances = new WeakMap<Runtime, T>();
  return () => {
    const key = runtime();
    let value = instances.get(key);
    if (!value) {
      value = create();
      instances.set(key, value);
    }
    return value;
  };
}

// Resolve at invocation time, including functions destructured by the runners.
export const repositories: RepositorySource = {
  pin: (...args) => runtime().source.pin(...args),
  authorize: (...args) => runtime().source.authorize(...args),
  verifyAccess: (...args) => runtime().source.verifyAccess(...args),
  evidence: (...args) => runtime().source.evidence(...args),
  investigate: (...args) => runtime().source.investigate(...args),
  files: (...args) => runtime().source.files(...args),
  pulls: (...args) => runtime().source.pulls(...args),
};
export function verifyLessonSources(
  lesson: Lesson,
  includeReports: boolean,
  signal?: AbortSignal,
) {
  return verify(repositories, lesson, includeReports, signal);
}
