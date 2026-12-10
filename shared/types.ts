export type Mode = "Explain" | "Teach-back" | "Align a feature";
export type Provider = "codex" | "claude";
export type Freshness = "current" | "historical" | "stale" | "unverified";
export type TargetInput = {
  checkoutPath: string | null;
  pr: string | number | null;
  baseRef: string | null;
  headRef: string | null;
};
export type TrackSelection = { repositoryId: string; trackId: string };
export type LearningTrack = {
  source?: "pinned-guides";
  id: string;
  title: string;
  description: string;
  paths: string[];
};
export type CatalogRepository = {
  id: string;
  name: string;
  system: string;
  checkoutPath: string;
  tracks: LearningTrack[];
};
export type LessonTarget = {
  track?: TrackSelection & Omit<LearningTrack, "id">;
  input: TargetInput;
  repo: string;
  checkout: string;
  url: string | null;
  pr: string | null;
  base: string | null;
  head: string;
  mergeBase: string | null;
  actor: string;
  audience: string;
  mode: Mode;
};
export type EvidenceRef = {
  observation?: { environment: string; from: string; to: string };
  anchorRevision?: string;
  id: string;
  kind: "code" | "diff" | "test" | "guide" | "context";
  path: string;
  url: string | null;
  start: number;
  end: number;
  revision: string | null;
  digest: string;
  retrieved: string;
  scope: string;
  text: string;
  freshness: Freshness;
};
export type Claim = {
  text: string;
  kind: "implemented" | "intended" | "observed" | "inferred" | "unresolved";
  evidence: string[];
};
export type Assessment = {
  status: "supported" | "conflicting" | "incomplete" | "not verifiable";
  feedback: string;
  evidence: string[];
};
export type MentalModel = {
  goal: string;
  steps: Claim[];
  owners: string[];
  invariants: string[];
  unknowns: string[];
};
export type Step = {
  node?: string;
  id: string;
  label: string;
  evidence: string[];
  claimIds: string[];
  kind?: Claim["kind"];
};
type SceneBase = {
  scenarios?: { name: string; steps: string[] }[];
  id: string;
  title: string;
  evidence: string[];
  claimIds: string[];
  steps: Step[];
  revision: string;
  freshness: Freshness;
};
export type BoardScene = SceneBase &
  (
    | { type: "code" | "diff"; source: string }
    | { type: "timeline" }
    | { type: "graph"; edges: { from: string; to: string; label?: string }[] }
    | { type: "comparison" }
  );
export type Message = {
  extended?: boolean;
  updatedDirections?: string;
  sceneId?: string;
  superseded?: boolean;
  id: string;
  role: "teacher" | "learner";
  text: string;
  evidence: string[];
  time: number;
  assessments?: Assessment[];
};
export type TeacherTurn = {
  id: string;
  reply: string;
  assessments: Assessment[];
  board: BoardScene | null;
  next: "listening" | "prediction" | "clarify" | "open";
};
export type LessonCard = {
  version: number;
  recap: string;
  checks: string[];
  sources: string[];
  decisions: string[];
  shareStatus: "private";
};
export type Lesson = {
  phase?: "retrieving" | "composing" | null;
  view?: { scene: string; step: string; pinned: boolean };
  id: string;
  target: LessonTarget;
  provider: Provider;
  seq: number;
  messages: Message[];
  board: BoardScene[];
  evidence: EvidenceRef[];
  card: LessonCard;
  state: string;
  latest: string | null;
  context: string;
  active: string | null;
  model: MentalModel | null;
  metrics: {
    hits: number;
    misses: number;
    firstBoardMs: number | null;
    turnMs: number | null;
    transfer: "supported" | "open" | null;
  };
  created: number;
};
