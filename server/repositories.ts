import { reportPin } from "./continuity";
import type {
  EvidenceRef,
  Lesson,
  LessonTarget,
  Mode,
  PullSuggestion,
  TargetInput,
} from "../shared/types";
import { bindLocalTarget, requireOwner, type Principal } from "./identity";
import * as git from "./git";
import { pullSuggestions } from "./pull-requests";

export interface RepositorySource {
  pin(input: TargetInput, mode: Mode, audience: string, fetchApproval?: string): Promise<LessonTarget>;
  authorize(
    targets: readonly LessonTarget[],
    signal?: AbortSignal,
  ): Promise<void>;
  verifyAccess(target: LessonTarget, signal?: AbortSignal): Promise<void>;
  evidence(
    target: LessonTarget,
    query?: string,
    signal?: AbortSignal,
    ranges?: {
      source: string;
      path: string;
      start: number;
      end: number;
      digest: string;
    }[],
  ): Promise<EvidenceRef[]>;
  investigate(
    target: LessonTarget,
    query: string,
    signal: AbortSignal,
    needles?: string[],
  ): Promise<(EvidenceRef & { repository: string })[]>;
  files(
    target: LessonTarget,
    directory: string,
  ): Promise<{ path: string; read(): Promise<string> }[]>;
  pulls(checkout: string, state: "open" | "merged"): Promise<PullSuggestion[]>;
}

export function localRepositories(owner: Principal): RepositorySource {
  return {
    async pin(input, mode, audience, fetchApproval) {
      return bindLocalTarget(owner, await git.pin(input, mode, audience, undefined, fetchApproval));
    },
    async authorize(targets, signal) {
      signal?.throwIfAborted();
      for (const target of targets) requireOwner(owner, target);
    },
    async verifyAccess(target, signal) {
      requireOwner(owner, target);
      await git.verifyAccess(target, signal);
    },
    async evidence(target, ...args) {
      requireOwner(owner, target);
      return git.evidence(target, ...args);
    },
    async investigate(target, ...args) {
      requireOwner(owner, target);
      return git.investigateGit(target, ...args);
    },
    async files(target, directory) {
      requireOwner(owner, target);
      const rows = await git.git(
        target.checkout,
        "ls-tree",
        "-r",
        target.head,
        "--",
        directory,
      );
      return rows.split("\n").flatMap((row) => {
        const match = row.match(/^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/);
        if (!match) return [];
        const [, blob, path] = match;
        return [
          {
            path,
            read: () => git.git(target.checkout, "cat-file", "blob", blob),
          },
        ];
      });
    },
    pulls: pullSuggestions,
  };
}

// Grants cover every referenced repository, even for closed tangents. Only
// material being opened needs a live checkout on the standalone machine.
export async function verifyLessonSources(
  source: RepositorySource,
  lesson: Lesson,
  includeReports: boolean,
  signal?: AbortSignal,
) {
  const pins = lesson.investigation?.pins ?? [];
  const dependencies = [lesson.target, ...pins];
  if (lesson.configPin) dependencies.push(lesson.configPin);
  await source.authorize(dependencies, signal);
  const visible = includeReports ? [lesson.target, ...pins] : [lesson.target];
  for (const ref of lesson.evidence ?? []) {
    if (!ref.reportId) continue;
    const pin = reportPin(lesson, ref);
    if (!pin) throw Error("The original investigation citation cannot be verified.");
    visible.push(pin);
  }
  const unique = new Map(
    visible.map((t) => [
      JSON.stringify([t.repositoryId, t.checkout, t.head, t.mergeBase]),
      t,
    ]),
  );
  await Promise.all(
    [...unique.values()].map((t) => source.verifyAccess(t, signal)),
  );
}
