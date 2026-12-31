import { PullRequests } from "./PullRequests";
import { writeLocation } from "./location";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Headphones,
  Mic,
  BookOpen,
  ChevronDown,
  FolderGit2,
  MessageCircle,
  Waypoints,
} from "lucide-react";
import { HttpError, request } from "./api";
import type {
  CatalogRepository,
  LearningTrack,
  Lesson,
  Mode,
  Provider,
  PullSuggestion,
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
// Fresh setup (no operator target) uses catalog order with a HEAD walkthrough.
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
type StartAudio = "text" | "listen" | "talk";

export function Target({
  hasVoice,
  microphone = hasVoice,
  initial,
  catalog: library,
  provider,
  onProvider,
  onStart,
}: {
  initial: TargetInput;
  catalog: Catalog;
  provider: Provider;
  onProvider: (p: Provider) => void;
  hasVoice: boolean;
  microphone?: boolean;
  onStart: (l: Lesson, audio: StartAudio, context?: AudioContext) => void;
}) {
  const [audio, setAudio] = useState<StartAudio>(() => {
    try { return hasVoice && localStorage.getItem("teacher.startAudio") === "listen" ? "listen" : "text"; }
    catch { return "text"; }
  });
  const [link]=useState(()=>new URLSearchParams(location.search));
  const [packId,setPackId] = useState(() => library.packs?.find(p=>p.id===link.get("pack"))?.id ?? library.packs?.[0]?.id);
  const selected = library.packs?.find(p=>p.id===packId);
  const catalog = selected ?? library;
  const managed = library.managed;
  const requested=managed && link.get("repo")===CUSTOM ? null : link.get("repo");
  const startRepo=requested===CUSTOM||catalog.repositories.some(r=>r.id===requested)
    ? requested! : initialRepository(initial,catalog);
  const startTrack=link.get("track");
  const startRevision=link.get("revision");
  const linkedPR = startRevision === "pr" && startRepo !== CUSTOM && /^[1-9]\d*$/.test(link.get("pr") ?? "") ? link.get("pr") : null;
  const fresh = !initial.checkoutPath;
  const [repoId, setRepoId] = useState(startRepo),
    [trackId, setTrackId] = useState(() => {
      const repo = catalog.repositories.find(r=>r.id===startRepo);
      if(!managed && startTrack==="all")return "";
      return repo?.tracks.find(t=>t.id===startTrack)?.id ?? repo?.tracks[0]?.id ?? "";
    }),
    [selectedPR, pickPR] = useState<PullSuggestion>(),
    [checkout, setCheckout] = useState(initial.checkoutPath ?? ""),
    [pr, setPR] = useState(String(linkedPR ?? initial.pr ?? "")),
    [base, setBase] = useState(initial.baseRef ?? ""),
    [head, setHead] = useState(initial.headRef ?? ""),
    [refs, setRefs] = useState(!linkedPR && !!(initial.baseRef || initial.pr && initial.headRef)),
    [rev, setRev] = useState<Revision>(
      managed ? "head" : startRevision==="pr" || startRevision==="head" || startRevision==="ref" ? startRevision : fresh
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
    effectiveTrackId = rev === "pr" ? "" : trackId,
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
      writeLocation({pack:packId,repo:repoId,track:rev==="pr" ? "pull-request" : track?.id??"all",mode,revision:rev,
        pr:rev==="pr" && repo && /^[1-9]\d*$/.test(pr) ? pr : undefined});
  },[packId,repoId,track?.id,mode,rev,pr]);
  function chooseRepository(id: string, available:Catalog = catalog) {
    setRepoId(id);
    const next = available.repositories.find((r) => r.id === id);
    setTrackId(next?.tracks[0]?.id ?? "");
    setRefs(false);
    setPR("");
    pickPR(undefined);
    setError("");
  }
  function chooseTrack(id: string) {
    setTrackId(id);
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
            {rev === "pr" ? selectedPR?.title ?? "Understand a pull request" : track
              ? track.title
              : repo
                ? "The whole " + repo.name + " repository"
                : "Your own checkout"}
            .
          </b>{" "}
          {rev === "pr" && mode === "Explain" ? "We’ll trace what changed for the caller, then check the tests and remaining risks." : said[mode](track?.source === "pinned-guides")}
        </p>
        <dl className="plan">
          <dt>System</dt>
          <dd>{repo ? repo.name : "Custom checkout"}</dd>
          <dt>Track</dt>
          <dd>{rev === "pr" ? "Pull request walkthrough" : track ? track.title : "Whole repository"}</dd>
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
          const form = e.currentTarget;
          let context: AudioContext | undefined;
          // Unlock playback during the click, before pinning can consume user activation.
          if (audio !== "text") {
            try {
              context = new AudioContext();
              if (context.state === "suspended") void context.resume().catch(() => {});
            } catch { /* The voice session can retry after pinning. */ }
          }
          try {
            const payload = {
              packId: repo && !track ? packId : undefined,
              target: {
                checkoutPath: repo ? repo.checkoutPath : checkout,
                pr: rev === "pr" && pr.trim() ? selectedPR?.url ?? pr.trim() : null,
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
                  ? { repositoryId: repo.id, trackId: track.id, packId }
                  : undefined,
              mode,
              provider,
              audience,
            };
            let lesson: Lesson;
            try {
              lesson = await request<Lesson>("lessons", payload);
            } catch (error) {
              if (!(error instanceof HttpError && error.status === 409 && error.fetchApproval)) throw error;
              if (!form.isConnected || !window.confirm(error.message)) return;
              lesson = await request<Lesson>("lessons", { ...payload, fetchApproval: error.fetchApproval });
            }
            if (!form.isConnected) return;
            try { localStorage.setItem("teacher.startAudio", audio === "listen" ? "listen" : "text"); }
            catch { /* Preference storage is optional. */ }
            onStart(lesson, audio, context);
            context = undefined;
          } catch (e) {
            setError((e as Error).message);
          } finally {
            if (context) void context.close();
            setBusy(false);
          }
        }}
      >
        <div className="pickerScroll">
          <h1>
            Choose your target<span>.</span>
          </h1>
          {!!library.packs?.length && <section className="step">
            <h2>Cartridge <span>lesson library</span></h2>
            <span className="selectWrap">
              <select aria-label="Cartridge" value={packId} disabled={busy || library.packs.length===1}
                onChange={e=>{
                  const next=library.packs!.find(p=>p.id===e.target.value)!;
                  setPackId(next.id);
                  chooseRepository(next.repositories[0]?.id ?? CUSTOM,next);
                  setRev("head");
                  setHead("");
                  setBase("");
                }}>
                {library.packs.map(p=><option key={p.id} value={p.id}>{p.id} · v{p.version}</option>)}
              </select><ChevronDown size={16}/>
            </span>
          </section>}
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
                  {!managed && <optgroup label="Elsewhere">
                    <option value={CUSTOM}>Custom checkout…</option>
                  </optgroup>}
                </select>
                <ChevronDown size={16} />
              </span>
              {managed ? (!repo && <p>No available tracks for this profile.</p>) : repo ? (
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
                    onChange={(e) => {if(selectedPR){pickPR(undefined);setPR("")} setCheckout(e.target.value)}}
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
                ).filter(([id])=>!managed || id==="head").map(([id, label]) => (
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
                      onChange={(e) => {pickPR(undefined); setPR(e.target.value)}}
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
          {rev === "pr" && <>
            <p className="pullPlan"><strong>Pull request walkthrough</strong> · Scope of the change → Changed behavior → Tests and remaining risks</p>
            {selectedPR && <p className="pullPlan" role="status">
              <strong>#{selectedPR.number} · {selectedPR.title}</strong>
              {!!selectedPR.missing.length && !refs && <span> · Starting the lesson will ask before fetching missing commits from a matching GitHub remote. Missing {selectedPR.missing.map(id=>id.slice(0,10)).join(", ")}.</span>}
            </p>}
            {!refs && <PullRequests key={repoId} checkout={repo?.checkoutPath ?? checkout.trim()} value={pr}
              select={item=>{pickPR(item);setPR(String(item.number));setError("")}}/>}
          </>}
          {rev !== "pr" && repo && repo.tracks.length > 0 && (
            <section className="step">
              <h2>
                Track <span>what the lesson focuses on</span>
              </h2>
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
                {!managed && <div className="group">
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
                </div>}
              </div>
              <div className="about">
                {track ? (
                  <>
                    <p>{track.description}</p>
                    {track.sources && <details><summary>Investigation sources</summary>
                      {track.sources.investigate.length ? track.sources.investigate.map(r=>
                        <p key={r.repository}><b>{r.repository}</b> · {r.paths.join(", ")}</p>
                      ) : <p>Investigation is disabled for this track.</p>}
                    </details>}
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
          <div className="lessonLaunch">
            {hasVoice && <div className="startAudio" role="group" aria-label="Lesson audio">
              {([
                ["text", "Text", MessageCircle, "Read and type with audio off"],
                ["listen", "Listen only", Headphones, "Hear the teacher and type your replies. Microphone off."],
                ["talk", "Talk", Mic, "Start hands-free voice with your microphone"],
              ] as const).filter(([id]) => id !== "talk" || microphone).map(([id, label, Icon, hint]) =>
                <button type="button" key={id} disabled={busy} title={hint}
                  aria-pressed={audio === id} onClick={() => setAudio(id)}>
                  <Icon size={15}/>{label}
                </button>)}
            </div>}
            <button className="primary" disabled={busy || !!managed && !track}>
              {busy ? "Pinning sources…" : audio === "talk" ? "Start with mic" : "Start lesson"}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
