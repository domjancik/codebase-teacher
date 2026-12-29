export type Mode = "Explain" | "Teach-back" | "Align a feature";
export type Provider = "codex" | "claude";
export type Freshness = "current" | "historical" | "stale" | "unverified";
export type PullSuggestion = {
  number: number;
  url: string;
  title: string;
  author?: string;
  draft: boolean;
  files: number;
  date: string;
  missing: string[];
};
export type TargetInput = {
  checkoutPath: string | null;
  pr: string | number | null;
  baseRef: string | null;
  headRef: string | null;
};
export type SourcePolicy = {
  schemaVersion: 1;
  investigate: {repository:string; paths:string[]}[];
};
export type TrackSelection = { packId?: string; repositoryId: string; trackId: string };
export type LearningTrack = {
  sources?: SourcePolicy;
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
  knowledgePack?: {id:string;version:string};
  repositoryId?: string;
  deploymentExamples?: boolean;
  prTitle?: string;
  track?: TrackSelection & Omit<LearningTrack, "id"> & {
    pack?: { id: string; version: string };
    topics?: string[];
    summary?: string;
  };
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
  // Original investigation provenance. Legacy lesson evidence is primary by default.
  repository?: string;
  reportId?: string;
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
  kind: "implemented" | "tested" | "intended" | "observed" | "inferred" | "unresolved";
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
  group?: string;
  node?: string;
  id: string;
  label: string;
  evidence: string[];
  claimIds: string[];
  kind?: Claim["kind"];
};
type SceneBase = {
  layout?: import("./presentation").Layout;
  flow?: import("./flow").FlowStop[];
  parentId?: string;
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
  scenario?:number;
  spotlights?: {text:string;id:string}[];
  materials?: string[];
  investigationNotes?: { text: string; sources: string[] }[];
  topicNotes?: import("./recap").TopicNote[];
  startedTopics?: string[];
  coveredTopics?: string[];
  understoodTopic?: string;
  reviewId?: string;
  failure?: boolean;
  extended?: boolean;
  updatedDirections?: string;
  sceneId?: string;
  pointing?: {stop: number; text: string; evidence: string[]}[];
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
export type RecapContent = {
  recap: string;
  sources: string[];
  decisions: string[];
};
export type RecapRevision = RecapContent & { version: number; savedAt: number };
export type LessonCard = RecapContent & {
  version: number;
  edited?: boolean;
  suggestion?: RecapContent;
  history?: RecapRevision[];
  checks: string[];
  shareStatus: "private";
};
export type DiagramFocus = { scene: string; step: string; expand: boolean };
export type LessonAction = "investigate" | "answer" | "explain" | "hint" | "skip" | "research" | "prepare";
export type Concept = { messageId: string; cue: number; start: number; term: string; context: string };
export type Lesson = {
  configPin?: LessonTarget;
  investigation?: Investigation;
  reportCount?: number;
  tangents?: { status?: NonNullable<Finding["review"]>["status"]; after?: string; id: string; title: string }[];
  concepts?: Concept[];
  pace?: import("./flow").Pace;
  checks?: boolean;
  partial?: Message;
  pendingTurn?: { report?: string; scenario?: number; visibleScene?: string; focus?: DiagramFocus; action: LessonAction; text: string; previousState: string };
  phase?: "retrieving" | "composing" | "verifying" | null;
  view?: import("./presentation").BoardView;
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
    timing?: {
      retrievalMs: number;
      generationMs: number;
      validationMs: number;
      firstTextMs: number;
      firstAudioMs?: number;
    };
    transfer: "supported" | "open" | null;
  };
  created: number;
};

export type Finding = {
  review?: {
    id: string;
    claim: string;
    status: "confirmed" | "corrected" | "unresolved";
  };
  kind: "documented" | "implemented" | "tested" | "inferred";
  text: string;
  evidence: string[];
};
export type InvestigationReport = {
  view?: import("./presentation").BoardView;
  after?: string;
  id: string;
  title: string;
  findings: Finding[];
  unknowns: string[];
  proposals: { change: string; check: string; evidence: string[] }[];
  sources: (EvidenceRef & { repository: string })[];
};
export type Investigation = {
  open: boolean;
  pins: LessonTarget[];
  missing: string[];
  messages: Message[];
  reports: InvestigationReport[];
  checkpoint?: { state: string; pendingTurn?: Lesson["pendingTurn"] };
};
