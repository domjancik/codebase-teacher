import { writeLocation } from "./location";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  FolderGit2,
  MessageCircle,
  Waypoints,
} from "lucide-react";
import { request } from "./api";
import type {
  CatalogRepository,
  LearningTrack,
  Lesson,
  Mode,
  Provider,
  TargetInput,
} from "../shared/types";
import { type Catalog, CUSTOM, defaultRepository, systems } from "./catalog";
import { Teacher, type TeacherState } from "./Teacher";
export const modes = [
  { name: "Explain", icon: BookOpen, detail: "Trace a real code path" },
  {
    name: "Teach-back",
    icon: MessageCircle,
    detail: "Test your understanding",
  },
  {
    name: "Align a feature",
    icon: Waypoints,
    detail: "Compare intent and code",
  },
] as const;
const said: Record<Mode, (guide: boolean) => string> = {
  Explain: (guide) =>
    guide
      ? "I’ll walk you through the pinned guides. Stop me with a question any time."
      : "I’ll trace it through the code and show the source for every step.",
  "Teach-back": () =>
    "You explain it first. Then I check your account against the source.",
  "Align a feature": () =>
    "Tell me what the feature should do and I’ll compare it with the code.",
};
type Revision = "head" | "pr" | "ref";
// Fresh setup (no operator target) lands on demo-mono with a HEAD walkthrough.
// An operator-configured checkout keeps its path, PR and refs; when the path
// matches a catalog entry the picker shows that entry, otherwise "Custom".
function initialRepository(initial: TargetInput, catalog: Catalog) {
  if (!initial.checkoutPath) return defaultRepository(catalog)?.id ?? CUSTOM;
  const match = catalog.repositories.find(
    (r) => r.checkoutPath === initial.checkoutPath,
  );
  return match?.id ?? CUSTOM;
}
// The catalog may name a group per track. Without one, pinned guides lead as
// the starting point and the rest are code paths.
function grouped(repo: CatalogRepository) {
  const groups = new Map<string, LearningTrack[]>();
  for (const t of repo.tracks) {
    const name =
      (t as LearningTrack & { group?: string }).group ??
      (t.source === "pinned-guides" ? "Start here" : "Code paths");
    groups.set(name, [...(groups.get(name) ?? []), t]);
  }
  return [...groups.entries()];
}
export function Target({
  initial,
  catalog,
  provider,
  onProvider,
  onStart,
}: {
  initial: TargetInput;
  catalog: Catalog;
  provider: Provider;
  onProvider: (p: Provider) => void;
  onStart: (l: Lesson) => void;
}) {
  const [link]=useState(()=>new URLSearchParams(location.search));
  const requested=link.get("repo");
  const startRepo=requested===CUSTOM||catalog.repositories.some(r=>r.id===requested)
    ? requested! : initialRepository(initial,catalog);
  const startTrack=link.get("track");
  const startRevision=link.get("revision");
  const fresh = !initial.checkoutPath;
  const [repoId, setRepoId] = useState(startRepo),
    [trackId, setTrackId] = useState(() => {
      const repo = catalog.repositories.find(r=>r.id===startRepo);
      if(startTrack==="all")return "";
      return repo?.tracks.find(t=>t.id===startTrack)?.id ?? repo?.tracks[0]?.id ?? "";
    }),
    // A pull request lesson covers the whole diff unless the learner picks a
    // track; the backend narrows PR evidence to the track's paths.
    [trackChosen, setTrackChosen] = useState(startRevision === "pr" && !!trackId && startTrack === trackId),
    [checkout, setCheckout] = useState(initial.checkoutPath ?? ""),
    [pr, setPR] = useState(String(initial.pr ?? "")),
    [base, setBase] = useState(initial.baseRef ?? ""),
    [head, setHead] = useState(initial.headRef ?? ""),
    [refs, setRefs] = useState(!!initial.headRef),
    [rev, setRev] = useState<Revision>(
      startRevision==="pr" || startRevision==="head" || startRevision==="ref" ? startRevision : fresh
        ? "head"
        : initial.headRef && !initial.pr && !initial.baseRef
          ? "ref"
          : "pr",
    ),
    [mode, setMode] = useState<Mode>(modes.find(m=>m.name===link.get("mode"))?.name??"Explain"),
    [audience, setAudience] = useState("Developer"),
    [busy, setBusy] = useState(false),
    [greeted, setGreeted] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setGreeted(true), 2800);
    return () => clearTimeout(timer);
  }, []);
  const repo: CatalogRepository | null =
      catalog.repositories.find((r) => r.id === repoId) ?? null,
    effectiveTrackId = rev === "pr" && !trackChosen ? "" : trackId,
    track = repo?.tracks.find((t) => t.id === effectiveTrackId) ?? null,
    host: TeacherState = busy ? "searching" : greeted ? "ready" : "greeting",
    revision =
      rev === "pr"
        ? pr
          ? "Pull request " + pr
          : "Pull request"
        : rev === "ref"
          ? head || "HEAD"
          : "HEAD";
  useEffect(()=>{
    if(new URLSearchParams(location.search).has("setup"))
      writeLocation({repo:repoId,track:track?.id??"all",mode,revision:rev});
  },[repoId,track?.id,mode,rev]);
  function chooseRepository(id: string) {
    setRepoId(id);
    const next = catalog.repositories.find((r) => r.id === id);
    setTrackId(next?.tracks[0]?.id ?? "");
    setTrackChosen(false);
    setError("");
  }
  function chooseTrack(id: string) {
    setTrackId(id);
    setTrackChosen(true);
  }
  return (
    <div className="setup">
      <aside className="host">
        <div className="hostFigure">
          <Teacher state={host} />
        </div>
        <p className="hostSays">What do you want to understand today?</p>
        <p className="hostPlan">
          <b>
            {track
              ? track.title
              : repo
                ? "The whole " + repo.name + " repository"
                : "Your own checkout"}
            .
          </b>{" "}
          {said[mode](track?.source === "pinned-guides")}
        </p>
        <dl className="plan">
          <dt>System</dt>
          <dd>{repo ? repo.name : "Custom checkout"}</dd>
          <dt>Track</dt>
          <dd>{track ? track.title : "Whole repository"}</dd>
          <dt>Revision</dt>
          <dd>{revision}</dd>
          <dt>Mode</dt>
          <dd>{mode}</dd>
        </dl>
      </aside>
      <form
        className="picker"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            onStart(
              await request("lessons", {
                target: {
                  checkoutPath: repo ? repo.checkoutPath : checkout,
                  pr: rev === "pr" && pr ? pr : null,
                  baseRef: rev === "pr" && refs && base ? base : null,
                  headRef:
                    rev === "head"
                      ? "HEAD"
                      : rev === "ref" || refs
                        ? head || "HEAD"
                        : null,
                },
                track:
                  repo && track
                    ? { repositoryId: repo.id, trackId: track.id }
                    : undefined,
                mode,
                provider,
                audience,
              }),
            );
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="pickerScroll">
          <h1>
            Choose your target<span>.</span>
          </h1>
          <div className="pickRow">
            <section className="step">
              <h2>
                System <span>where the code lives</span>
              </h2>
              <span className="selectWrap">
                <select
                  aria-label="Repository"
                  value={repoId}
                  onChange={(e) => chooseRepository(e.target.value)}
                >
                  {systems(catalog).map(([system, repos]) => (
                    <optgroup key={system} label={system}>
                      {repos.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                          {r.tracks.length
                            ? " · " +
                              r.tracks.length +
                              " track" +
                              (r.tracks.length === 1 ? "" : "s")
                            : ""}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <optgroup label="Elsewhere">
                    <option value={CUSTOM}>Custom checkout…</option>
                  </optgroup>
                </select>
                <ChevronDown size={16} />
              </span>
              {repo ? (
                <p className="checkoutPath">
                  <FolderGit2 size={13} />
                  <code>{repo.checkoutPath}</code>
                </p>
              ) : (
                <label>
                  Local checkout
                  <input
                    value={checkout}
                    required
                    onChange={(e) => setCheckout(e.target.value)}
                    placeholder="/path/to/your/repository"
                    spellCheck={false}
                  />
                </label>
              )}
            </section>
            <section className="step">
              <h2>
                Revision <span>what the lesson is pinned to</span>
              </h2>
              <div className="seg" role="group" aria-label="Revision">
                {(
                  [
                    ["head", "Current HEAD"],
                    ["pr", "Pull request"],
                    ["ref", "Other ref"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    className={rev === id ? "on" : ""}
                    aria-pressed={rev === id}
                    onClick={() => setRev(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {rev === "pr" && (
                <>
                  <label>
                    Pull request
                    <input
                      placeholder="PR URL or number"
                      required={!refs}
                      value={pr}
                      onChange={(e) => setPR(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="disclose"
                    onClick={() => setRefs(!refs)}
                    aria-expanded={refs}
                  >
                    <ChevronDown size={14} />
                    Explicit Git refs
                  </button>
                  {refs && (
                    <div className="fields">
                      <label>
                        Base ref
                        <input
                          required
                          value={base}
                          onChange={(e) => setBase(e.target.value)}
                          placeholder="main"
                        />
                      </label>
                      <label>
                        Head ref
                        <input
                          required
                          value={head}
                          onChange={(e) => setHead(e.target.value)}
                          placeholder="feature branch or SHA"
                        />
                      </label>
                    </div>
                  )}
                </>
              )}
              {rev === "ref" && (
                <label>
                  Head ref
                  <input
                    value={head}
                    placeholder="Branch, tag or SHA"
                    onChange={(e) => setHead(e.target.value)}
                  />
                </label>
              )}
              {rev === "head" && (
                <p className="hint">
                  Pins the commit the checkout is on right now.
                </p>
              )}
            </section>
          </div>
          {repo && repo.tracks.length > 0 && (
            <section className="step">
              <h2>
                Track <span>what the lesson focuses on</span>
              </h2>
              {rev === "pr" && (
                <p className="hint">
                  A pull request lesson covers the whole diff. Pick a track to
                  narrow it to that track’s paths.
                </p>
              )}
              <div className="groups" role="group" aria-label="Learning track">
                {grouped(repo).map(([name, tracks], i) => (
                  <div className={"group" + (i ? "" : " first")} key={name}>
                    <h3>{name}</h3>
                    <div className="groupRows">
                      {tracks.map((t) => (
                        <button
                          type="button"
                          key={t.id}
                          className={
                            "trk" + (effectiveTrackId === t.id ? " on" : "")
                          }
                          aria-pressed={effectiveTrackId === t.id}
                          onClick={() => chooseTrack(t.id)}
                        >
                          {t.title}
                          <small>
                            {t.source === "pinned-guides" ? "guide" : "code"} ·{" "}
                            {t.paths.length}
                          </small>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="group">
                  <h3>No scope</h3>
                  <div className="groupRows">
                    <button
                      type="button"
                      className={"trk" + (effectiveTrackId === "" ? " on" : "")}
                      aria-pressed={effectiveTrackId === ""}
                      onClick={() => chooseTrack("")}
                    >
                      Whole repository
                    </button>
                  </div>
                </div>
              </div>
              <div className="about">
                {track ? (
                  <>
                    <p>{track.description}</p>
                    <ul aria-label="Track paths">
                      {track.paths.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>No path scope. Ask about any file in {repo.name}.</p>
                )}
              </div>
            </section>
          )}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="go">
          <div className="modes" role="group" aria-label="Teaching mode">
            {modes.map((m) => (
              <button
                type="button"
                key={m.name}
                className={mode === m.name ? "on" : ""}
                aria-pressed={mode === m.name}
                onClick={() => setMode(m.name)}
              >
                <m.icon size={16} />
                <strong>{m.name}</strong>
                <small>{m.detail}</small>
              </button>
            ))}
          </div>
          <label className="pick">
            Audience
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            >
              <option>Developer</option>
              <option>New teammate</option>
              <option>Feature owner</option>
            </select>
          </label>
          <label className="pick">
            Runner
            <select
              value={provider}
              onChange={(e) => onProvider(e.target.value as Provider)}
            >
              <option value="codex">Codex CLI</option>
              <option value="claude">Claude Code</option>
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Pinning sources…" : "Start lesson"}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </div>
  );
}
