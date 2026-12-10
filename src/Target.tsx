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
  MessageCircle,
  Waypoints,
} from "lucide-react";
import { request } from "./api";
import type { Lesson, Mode, Provider, TargetInput } from "../shared/types";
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
export function Target({
  initial,
  provider,
  onStart,
}: {
  initial: TargetInput;
  provider: Provider;
  onStart: (l: Lesson) => void;
}) {
  const [checkout, setCheckout] = useState(initial.checkoutPath ?? ""),
    [pr, setPR] = useState(String(initial.pr ?? "")),
    [base, setBase] = useState(initial.baseRef ?? ""),
    [head, setHead] = useState(initial.headRef ?? ""),
    [refs, setRefs] = useState(!!initial.headRef),
    [type, setType] = useState(
      initial.headRef && !initial.pr && !initial.baseRef ? "subsystem" : "pr",
    ),
    [mode, setMode] = useState<Mode>("Explain"),
    [audience, setAudience] = useState("Developer"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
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
          Start with a local checkout. Each lesson stays anchored to one
          revision.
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
                  checkoutPath: checkout,
                  pr: type === "pr" && pr ? pr : null,
                  baseRef: type === "pr" && refs && base ? base : null,
                  headRef: type === "subsystem" || refs ? head || "HEAD" : null,
                },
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
            <h2>Source target</h2>
          </div>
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
          <div className="targettabs">
            <button
              type="button"
              className={type === "pr" ? "active" : ""}
              onClick={() => setType("pr")}
            >
              <GitPullRequest size={14} />
              Pull request
            </button>
            <button
              type="button"
              className={type === "subsystem" ? "active" : ""}
              onClick={() => setType("subsystem")}
            >
              <GitBranch size={14} />
              Subsystem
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
            </label>
          )}
        </section>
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
