import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Layers3,
  MessageCircle,
  Route,
  Waypoints,
} from "lucide-react";
import { request } from "./api";
import type {
  CatalogRepository,
  Lesson,
  Mode,
  Provider,
  TargetInput,
} from "../shared/types";
import { type Catalog, CUSTOM, defaultRepository, systems } from "./catalog";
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
export function Target({
  initial,
  catalog,
  provider,
  onStart,
}: {
  initial: TargetInput;
  catalog: Catalog;
  provider: Provider;
  onStart: (l: Lesson) => void;
}) {
  const fresh = !initial.checkoutPath;
  const [repoId, setRepoId] = useState(() =>
      initialRepository(initial, catalog),
    ),
    [trackId, setTrackId] = useState(() => {
      const id = initialRepository(initial, catalog);
      return catalog.repositories.find((r) => r.id === id)?.tracks[0]?.id ?? "";
    }),
    // A pull request lesson covers the whole diff unless the learner picks a
    // track card; the backend narrows PR evidence to the track's paths.
    [trackChosen, setTrackChosen] = useState(false),
    [checkout, setCheckout] = useState(initial.checkoutPath ?? ""),
    [pr, setPR] = useState(String(initial.pr ?? "")),
    [base, setBase] = useState(initial.baseRef ?? ""),
    [head, setHead] = useState(initial.headRef ?? ""),
    [refs, setRefs] = useState(!!initial.headRef),
    [type, setType] = useState(
      fresh || (initial.headRef && !initial.pr && !initial.baseRef)
        ? "subsystem"
        : "pr",
    ),
    [mode, setMode] = useState<Mode>("Explain"),
    [audience, setAudience] = useState("Developer"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const repo: CatalogRepository | null =
      catalog.repositories.find((r) => r.id === repoId) ?? null,
    grouped = systems(catalog),
    effectiveTrackId = type === "pr" && !trackChosen ? "" : trackId,
    track = repo?.tracks.find((t) => t.id === effectiveTrackId) ?? null;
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
      <div className="intro">
        <div className="eyeline">
          <span /> LESSON SETUP
        </div>
        <h1>
          Choose your target<span>.</span>
        </h1>
        <p>
          Pick a Sample system and a learning track, or point at any local
          checkout. Each lesson stays anchored to one revision.
        </p>
        <div className="blueprint" aria-hidden="true">
          <div className="sheet back" />
          <div className="sheet mid" />
          <div className="sheet front">
            <GitBranch />
          </div>
          <i />
          <b />
        </div>
      </div>
      <form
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
                  pr: type === "pr" && pr ? pr : null,
                  baseRef: type === "pr" && refs && base ? base : null,
                  headRef: type === "subsystem" || refs ? head || "HEAD" : null,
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
        <section className="formSection">
          <div className="sectionTitle">
            <FolderGit2 />
            <h2>Source</h2>
          </div>
          <label className="systemPick">
            Sample system
            <span className="selectWrap">
              <select
                aria-label="Repository"
                value={repoId}
                onChange={(e) => chooseRepository(e.target.value)}
              >
                {grouped.map(([system, repos]) => (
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
              <ChevronDown size={15} />
            </span>
          </label>
          {repo ? (
            <p className="checkoutPath">
              <FolderGit2 size={12} />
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
          <div className="targettabs" role="group" aria-label="Revision">
            <button
              type="button"
              className={type === "subsystem" ? "active" : ""}
              aria-pressed={type === "subsystem"}
              onClick={() => setType("subsystem")}
            >
              <GitBranch size={14} />
              Walkthrough
            </button>
            <button
              type="button"
              className={type === "pr" ? "active" : ""}
              aria-pressed={type === "pr"}
              onClick={() => setType("pr")}
            >
              <GitPullRequest size={14} />
              Pull request
            </button>
          </div>
          {type === "pr" ? (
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
          ) : (
            <label>
              Head ref
              <input
                value={head}
                placeholder="HEAD"
                onChange={(e) => setHead(e.target.value)}
              />
              <small className="hint">
                Leave empty to walk the checkout’s current HEAD.
              </small>
            </label>
          )}
        </section>
        {repo && repo.tracks.length > 0 && (
          <section className="formSection">
            <div className="sectionTitle">
              <Route />
              <h2>Learning track</h2>
              <small className="sectionNote">
                {repo.name} · {repo.tracks.length} tracks
              </small>
            </div>
            {type === "pr" && (
              <p className="hint trackHint">
                A pull request lesson covers the whole diff. Pick a track to
                narrow it to that track’s paths.
              </p>
            )}
            <div className="tracks" role="group" aria-label="Learning track">
              {repo.tracks.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={effectiveTrackId === t.id ? "active" : ""}
                  aria-pressed={effectiveTrackId === t.id}
                  onClick={() => chooseTrack(t.id)}
                >
                  <strong>{t.title}</strong>
                  <small>{t.description}</small>
                  <span className="paths">
                    <Layers3 size={11} />
                    {t.paths.length} path{t.paths.length === 1 ? "" : "s"}
                  </span>
                  {effectiveTrackId === t.id && (
                    <Check className="tick" size={12} />
                  )}
                </button>
              ))}
              <button
                type="button"
                className={"whole " + (effectiveTrackId === "" ? "active" : "")}
                aria-pressed={effectiveTrackId === ""}
                onClick={() => chooseTrack("")}
              >
                <strong>Whole repository</strong>
                <small>No path scope. Ask about any file.</small>
                {effectiveTrackId === "" && <Check className="tick" size={12} />}
              </button>
            </div>
            {track && (
              <ul className="trackPaths" aria-label="Track paths">
                {track.paths.map((p) => (
                  <li key={p}>
                    <code>{p}</code>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="formSection">
          <div className="sectionTitle">
            <Compass />
            <h2>Teaching mode</h2>
          </div>
          <div className="modes" role="group" aria-label="Teaching mode">
            {modes.map((m) => (
              <button
                type="button"
                key={m.name}
                className={mode === m.name ? "active" : ""}
                aria-pressed={mode === m.name}
                onClick={() => setMode(m.name)}
              >
                <m.icon size={19} />
                <strong>{m.name}</strong>
                <small>{m.detail}</small>
                {mode === m.name && <Check className="tick" size={12} />}
              </button>
            ))}
          </div>
        </section>
        <div className="formFoot">
          <label className="audience">
            Audience{" "}
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            >
              <option>Developer</option>
              <option>New teammate</option>
              <option>Feature owner</option>
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Pinning sources…" : "Start lesson"}
            <ArrowRight size={16} />
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
