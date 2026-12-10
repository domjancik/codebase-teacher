import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { TeacherReply } from "./TeacherReply";
import {
  Activity,
  ArrowUp,
  AudioLines,
  Check,
  CircleHelp,
  ClosedCaption,
  FileText,
  FolderGit2,
  GitBranch,
  History,
  Layers3,
  LockKeyhole,
  MessageSquare,
  Mic,
  MicOff,
  PanelRight,
  Plus,
  RefreshCw,
  Route,
  Square,
  Terminal,
  X,
} from "lucide-react";
import type { Lesson, TargetInput, Provider } from "../shared/types";
import { request } from "./api";
import { Target } from "./Target";
import { Board } from "./Board";
import { Avatar, type Mood } from "./Avatar";
import { type Catalog, loadCatalog } from "./catalog";
import { LessonVoice, type SpokenCue } from "./voice";
import "./style.css";
type Panel = "history" | "diagnostics" | "recap" | null;
const empty: TargetInput = {
  checkoutPath: null,
  pr: null,
  baseRef: null,
  headRef: null,
};
const moodLabel: Record<Mood, string> = {
  standby: "Standby",
  ready: "Ready",
  reading: "Reading sources",
  speaking: "Speaking",
  listening: "Listening",
};
function useNarrow() {
  const query = "(max-width: 800px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query),
      on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}
function App() {
  const narrow = useNarrow();
  const [ready, setReady] = useState(false);
  const [l, setLesson] = useState<Lesson | null>(null),
    [initial, setInitial] = useState(empty),
    [catalog, setCatalog] = useState<Catalog>({ repositories: [] }),
    [provider, setP] = useState<Provider>("codex"),
    [hasVoice, setHasVoice] = useState(false),
    [setup, setSetup] = useState(true),
    [tab, setTab] = useState("board"),
    [openScene, setOpenScene] = useState<{ id: string } | null>(null),
    [panel, setPanel] = useState<Panel>(null),
    [dialog, setDialog] = useState<any>(null),
    [recap, setRecap] = useState(""),
    [decisions, setDecisions] = useState(""),
    [recapVersion, setRV] = useState(0),
    [err, setErr] = useState(""),
    [draft, setDraft] = useState(""),
    [voiceStatus, setVS] = useState(""),
    [spokenCue, setSpokenCue] = useState<SpokenCue | null>(null),
    [hands, setHands] = useState(true),
    [revises, setRevises] = useState(""),
    [caption, setCaption] = useState(""),
    [captions, setCaptions] = useState(true),
    [level, setLevel] = useState(0),
    [width, setWidth] = useState(33);
  const current = useRef<Lesson | null>(null),
    voice = useRef<LessonVoice | null>(null),
    spoken = useRef(""),
    epoch = useRef(0),
    end = useRef<HTMLDivElement>(null),
    composer = useRef<HTMLTextAreaElement>(null);
  function update(next: Lesson) {
    current.current = next;
    setLesson(next);
    setP(next.provider);
  }
  function disconnect() {
    voice.current?.close();
    voice.current = null;
    setVS("");
    setSpokenCue(null);
    setHands(true);
    setLevel(0);
  }
  function enter(next: Lesson) {
    disconnect();
    epoch.current++;
    update(next);
    localStorage.setItem("teacher.lesson", next.id);
    setSetup(false);
    setOpenScene(null);
    setTab(next.target.mode === "Explain" ? "board" : "chat");
    setPanel(null);
    setErr("");
    setRevises("");
    setDraft("");
    setCaption("");
    spoken.current = "";
  }
  useEffect(() => {
    void (async () => {
      try {
        const [c, cat] = await Promise.all([request("config"), loadCatalog()]);
        setCatalog(cat);
        setInitial(c.target);
        setP(c.provider);
        setHasVoice(c.voice);
        const id = localStorage.getItem("teacher.lesson");
        if (id) enter(await request("lessons/" + id + "/open"));
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setReady(true);
      }
    })();
    return () => disconnect();
  }, []);
  useEffect(() => {
    if (!l || setup) return;
    const id = l.id,
      es = new EventSource("/api/lessons/" + id + "/events");
    es.onmessage = async (event) => {
      const ev = JSON.parse(event.data),
        v = epoch.current;
      try {
        const n: Lesson = await request("lessons/" + id);
        if (
          v !== epoch.current ||
          id !== current.current?.id ||
          n.seq < (current.current?.seq ?? 0)
        )
          return;
        update(n);
        if (
          ev.type === "completed" &&
          voice.current &&
          !n.active &&
          n.messages.at(-1)?.id === ev.turnId &&
          spoken.current !== ev.turnId
        ) {
          spoken.current = ev.turnId;
          requestAnimationFrame(() => {
            if (current.current?.seq === n.seq)
              void voice.current
                ?.speak(ev.turnId, n.messages.at(-1)!.text)
                .catch(() => setVS("Speech unavailable"));
          });
        }
      } catch (e) {
        if (v === epoch.current) {
          setErr((e as Error).message);
          disconnect();
          current.current = null;
          setLesson(null);
          setSetup(true);
        }
      }
    };
    return () => es.close();
  }, [l?.id, setup]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [l?.messages.length]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setPanel(null);
        if (voice.current) voice.current.stopSpeech();
      }
      if (e.code === "Space" && e.altKey && !hands && voice.current && !e.repeat) {
        e.preventDefault();
        voice.current.listen(e.type === "keydown");
      }
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
    };
  }, [hands]);
  const path = (suffix: string) => "lessons/" + l?.id + "/" + suffix;
  async function act(fn: () => Promise<unknown>) {
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function command(action: string, text = "") {
    if (!l) return;
    voice.current?.stopSpeech();
    await request(path("turn"), {
      text,
      action,
      revises: action === "answer" ? revises || undefined : undefined,
    });
    setRevises("");
    setDraft("");
    setCaption("");
  }
  function submit() {
    if (!draft.trim() || setup) return;
    void act(() => command("answer", draft.trim()));
  }
  async function openPanel(p: Panel) {
    setPanel(p);
    setDialog(null);
    setErr("");
    if (p === "history") setDialog(await request("lessons"));
    if (p === "diagnostics")
      setDialog(await request("diagnostics?provider=" + provider));
    if (p === "recap" && l) {
      setRecap(l.card.recap);
      setDecisions(l.card.decisions.join("\n"));
      setRV(l.card.version);
    }
  }
  function target() {
    disconnect();
    if (l?.active) void request(path("cancel"), {});
    epoch.current++;
    setSetup(true);
    setTab("board");
  }
  async function toggleVoice() {
    if (voice.current) {
      disconnect();
      return;
    }
    if (!l) return;
    setVS("Connecting…");
    const session = new LessonVoice(
      l.id,
      (text) => {
        if (voice.current === session) setCaption(text);
      },
      (text) => {
        if (voice.current !== session || current.current?.id !== l.id) return;
        setCaption("");
        void request("lessons/" + l.id + "/turn", { action: "answer", text })
          .catch((error) => {
            if (current.current?.id !== l.id) return;
            setErr(error.message);
            setDraft((d) => d ? d + "\n" + text : text);
          });
      },
      (status) => { if (voice.current === session) setVS(status); },
      () => {
        const a = current.current;
        if (voice.current === session && a?.id === l.id && a.active)
          void request("lessons/" + a.id + "/cancel", { turnId: a.active }).catch(() => {});
      },
      (v) => setLevel(Math.min(1, v * 5)),
      (cue) => { if (voice.current === session) setSpokenCue(cue); },
      () => !!current.current?.active,
    );
    voice.current = session;
    try {
      await session.open();
      const m = current.current?.messages.at(-1);
      if (voice.current === session && m?.role === "teacher") {
        spoken.current = m.id;
        await session.speak(m.id, m.text);
      }
    } catch (e) {
      if (voice.current === session) disconnect();
      throw e;
    }
  }
  const active = !!l && !setup,
    working = active && !!l.active,
    stopTurn = working && !draft.trim(),
    track = active ? l.target.track : undefined,
    mood: Mood =
      voiceStatus === "Speaking"
        ? "speaking"
        : voiceStatus === "Listening"
          ? "listening"
          : working
            ? "reading"
            : active
              ? "ready"
              : "standby",
    status = voiceStatus || moodLabel[mood];
  const presence = (
    <div className={"presence " + mood}>
      <Avatar mood={mood} />
      <div className="presenceText">
        <strong>Codebase Teacher</strong>
        <small className="status">
          <i className="dot" />
          <span>{status}</span>
        </small>
        {active && (
          <button className="context" onClick={target} title="New lesson">
            <Route size={12} />
            <span>
              {track ? track.title : l.target.repo.split("/").pop()}
              {" · "}
              {l.target.head.slice(0, 7)}
            </span>
            <Plus size={12} />
          </button>
        )}
      </div>
    </div>
  );
  return (
    <div
      className="app"
      style={{ "--rail": width + "%", "--level": level } as React.CSSProperties}
    >
      <header className="top">
        <div className="brand">
          <span>
            <Layers3 size={22} />
          </span>
          Codebase <strong>Teacher</strong>
        </div>
        <span className="headerLine" />
        <span className="workspace">
          {active
            ? (track ? track.title + " · " : "") + l.target.repo.split("/").pop()
            : "Learning studio"}
        </span>
        <nav>
          {active && (
            <button className="newLesson" onClick={target}>
              <Plus size={15} />
              <span>New lesson</span>
            </button>
          )}
          <button onClick={() => act(() => openPanel("history"))}>
            <History size={15} />
            <span>Lesson history</span>
          </button>
          <button
            title="Diagnostics"
            onClick={() => act(() => openPanel("diagnostics"))}
          >
            <Activity size={16} />
            <span>Diagnostics</span>
          </button>
        </nav>
      </header>
      {narrow && <div className="mobileStage">{presence}</div>}
      <div className="mobiletabs">
        <button
          className={tab === "chat" ? "active" : ""}
          onClick={() => setTab("chat")}
        >
          <MessageSquare />
          Conversation
        </button>
        <button
          className={tab === "board" ? "active" : ""}
          onClick={() => setTab("board")}
        >
          <PanelRight />
          Board
        </button>
      </div>
      <main className={"split mobile-" + tab}>
        <aside className="rail">
          <div className="railTop">
            <div className="kicker">
              <MessageSquare size={14} />
              CONVERSATION
            </div>
            <span className="private">
              <LockKeyhole size={11} />
              Private
            </span>
          </div>
          {!narrow && <div className="stage">{presence}</div>}
          <div className="conversation" aria-live="polite">
            {!active ? (
              <div className="hello">
                <small>TEACHER</small>
                <p>
                  Pick a Sample system and a learning track to begin. We’ll
                  use the pinned source as our reference.
                </p>
              </div>
            ) : (
              l.messages.map((m) => (
                <article className={"message " + m.role} key={m.id}>
                  <small>
                    {m.role === "teacher" ? "TEACHER" : "YOU"}
                    {m.superseded ? " · SUPERSEDED" : ""}
                  </small>
                  {m.role === "teacher" ? (
                    <TeacherReply text={m.text} cue={spokenCue?.messageId === m.id ? spokenCue.index : undefined} />
                  ) : (
                    <p>{m.text}</p>
                  )}
                  {m.sceneId && l.board.some((s) => s.id === m.sceneId && s.type === "graph") && (
                    <button onClick={() => {
                      setOpenScene({ id: m.sceneId! });
                      setTab("board");
                    }}>
                      <GitBranch size={14} /> View diagram
                    </button>
                  )}
                  {m.evidence.length > 0 && (
                    <details>
                      <summary>
                        {m.evidence.length} source
                        {m.evidence.length === 1 ? "" : "s"}
                      </summary>
                      {m.evidence.map((id) => {
                        const e = l.evidence.find((x) => x.id === id);
                        return (
                          e && (
                            <div key={id}>
                              {e.url ? (
                                <a
                                  target="_blank"
                                  rel="noreferrer"
                                  href={e.url}
                                >
                                  {e.path} · L{e.start}
                                </a>
                              ) : (
                                <code>
                                  {e.path} · L{e.start}
                                </code>
                              )}
                            </div>
                          )
                        );
                      })}
                    </details>
                  )}
                  {!m.superseded &&
                    m.id ===
                      l.messages
                        .filter((x) => x.role === "learner" && !x.superseded)
                        .at(-1)?.id && (
                      <button
                        className="editReply"
                        onClick={() => {
                          setDraft(m.text);
                          setRevises(m.id);
                          composer.current?.focus();
                        }}
                      >
                        Revise answer
                      </button>
                    )}
                </article>
              ))
            )}
            {working && <p className="thinking">Reading pinned evidence…</p>}
            <div ref={end} />
          </div>
          <div className="composeArea">
            {active && l.target.mode !== "Explain" && (
              <div className="actions">
                {[
                  ["skip", "Skip"],
                  ["hint", "Give me a hint"],
                  ["explain", "Explain it first"],
                ].map(([a, b]) => (
                  <button key={a} onClick={() => act(() => command(a))}>
                    {b}
                  </button>
                ))}
              </div>
            )}
            {active && !l.active && (l.state === "error" || l.state === "interrupted" ||
              l.messages.at(-1)?.role === "learner") && (
              <button onClick={() => act(() => command("retry"))}>
                {l.messages.at(-1)?.role === "learner" ? "Retry unanswered message" : "Retry turn"}
              </button>
            )}
            <div className="composer">
              <textarea
                ref={composer}
                aria-label="Message to teacher"
                disabled={!active}
                placeholder={
                  active ? "Ask your teacher…" : "Start a lesson to chat…"
                }
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
              <div className="composeTools">
                <button
                  title={
                    voiceStatus ? "Disconnect microphone" : "Connect microphone"
                  }
                  disabled={!active || !hasVoice}
                  onClick={() => act(toggleVoice)}
                >
                  {voiceStatus ? <MicOff size={16} /> : <Mic size={16} />}
                </button>
                {voiceStatus && !hands && (
                  <button
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      voice.current?.listen(true);
                    }}
                    onPointerUp={() => voice.current?.listen(hands)}
                    onPointerCancel={() => voice.current?.listen(false)}
                    title="Alt+Space"
                  >
                    Hold to talk
                  </button>
                )}
                <button
                  className="send"
                  aria-label={stopTurn ? "Stop turn" : "Send message"}
                  disabled={!active || (!working && !draft.trim())}
                  onClick={() =>
                    stopTurn
                      ? act(async () => {
                          voice.current?.stopSpeech();
                          await request(path("cancel"), {});
                        })
                      : submit()
                  }
                >
                  {stopTurn ? <Square size={13} /> : <ArrowUp size={16} />}
                </button>
              </div>
            </div>
            {voiceStatus && (
              <div className="voiceTools">
                <label>
                  <input
                    type="checkbox"
                    checked={hands}
                    onChange={(e) => {
                      setHands(e.target.checked);
                      voice.current?.setHandsFree(e.target.checked);
                    }}
                  />{" "}
                  Hands-free
                </label>
                <button
                  onClick={() => setCaptions(!captions)}
                  aria-pressed={captions}
                >
                  <ClosedCaption size={14} />
                  Captions
                </button>
              </div>
            )}
            <div className="runner">
              <Terminal size={14} />
              <label htmlFor="provider">Runner</label>
              <select
                id="provider"
                value={provider}
                onChange={(e) => {
                  const p = e.target.value as Provider;
                  voice.current?.stopSpeech();
                  if (active)
                    void act(async () =>
                      update(await request(path("provider"), { provider: p })),
                    );
                  else setP(p);
                }}
              >
                <option value="codex">Codex CLI</option>
                <option value="claude">Claude Code</option>
              </select>
            </div>
          </div>
        </aside>
        <div
          className="divider"
          tabIndex={0}
          role="separator"
          aria-label="Resize conversation"
          aria-orientation="vertical"
          aria-valuenow={width}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight")
              setWidth(
                Math.max(
                  26,
                  Math.min(42, width + (e.key === "ArrowLeft" ? -1 : 1)),
                ),
              );
          }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              setWidth(
                Math.max(
                  26,
                  Math.min(42, (e.clientX / window.innerWidth) * 100),
                ),
              );
          }}
        />
        <section className="board">
          <header className="boardTop">
            <div className="kicker">
              <PanelRight size={15} />
              TEACHING BOARD
            </div>
            <span className="revision">
              <GitBranch size={13} />
              {active ? l.target.head.slice(0, 8) : "No revision pinned"}
            </span>
            {active && (
              <button title="New lesson" onClick={target}>
                <Plus size={15} />
              </button>
            )}
          </header>
          <div className="boardScroll">
            {!ready ? (
              <div className="setup">Opening workspace…</div>
            ) : setup ? (
              <Target
                initial={initial}
                catalog={catalog}
                provider={provider}
                onStart={enter}
              />
            ) : (
              l && (
                <>
                  <div className="subject">
                    <div className="eyeline">
                      <span />
                      {l.target.mode.toUpperCase()}
                      {track && <em>· TRACK</em>}
                    </div>
                    <h1>{track ? track.title : l.target.repo.split("/").pop()}</h1>
                    <p>
                      {track && (
                        <>
                          {track.description}
                          <br />
                        </>
                      )}
                      {l.target.repo.split("/").pop()} ·{" "}
                      {l.target.pr || l.target.input.headRef} · {l.context}
                    </p>
                    {track && track.paths.length > 0 && (
                      <ul className="trackPaths" aria-label="Track paths">
                        {track.paths.map((p) => (
                          <li key={p}>
                            <code>{p}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="actions">
                      <button className="switch" onClick={target}>
                        <Route size={13} />
                        Change system or track
                      </button>
                      <button
                        onClick={() => act(() => request(path("refresh"), {}))}
                      >
                        <RefreshCw size={13} />
                        Check revision
                      </button>
                      {l.latest && (
                        <button
                          onClick={() =>
                            act(async () =>
                              enter(await request(path("latest"), {})),
                            )
                          }
                        >
                          Switch to latest
                        </button>
                      )}
                      <button onClick={() => act(() => openPanel("recap"))}>
                        <FileText size={13} />
                        Lesson recap
                      </button>
                      <button
                        onClick={() =>
                          act(() =>
                            command(
                              "research",
                              draft ||
                                "Research the rationale for this change.",
                            ),
                          )
                        }
                      >
                        <CircleHelp size={13} />
                        Research context
                      </button>
                    </div>
                  </div>
                  <Board key={l.id} l={l} openScene={openScene} spokenCue={spokenCue} />
                </>
              )
            )}
          </div>
        </section>
      </main>
      {active && voiceStatus && captions && (
        <div className="captions" aria-live="polite">
          <ClosedCaption size={15} />
          {spokenCue?.text || caption || voiceStatus}
        </div>
      )}
      <footer>
        <span>
          <i className="dot" />
          Local workspace
        </span>
        <span>
          <GitBranch size={12} />
          {active
            ? l.target.mode + (track ? " · " + track.title : "")
            : "No active lesson"}
        </span>
        <span className="footVoice">
          <AudioLines size={12} />
          {hasVoice ? "Voice available" : "Text only"}
          {active && voiceStatus && (
            <>
              <button
                aria-label="Toggle captions"
                aria-pressed={captions}
                onClick={() => setCaptions(!captions)}
              >
                <ClosedCaption size={12} />
              </button>
              <button onClick={disconnect}>Mute / disconnect</button>
            </>
          )}
        </span>
      </footer>
      {err && (
        <div className="toast" role="alert">
          {err}
          <button aria-label="Dismiss error" onClick={() => setErr("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {panel && (
        <div
          className="backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPanel(null);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={panel}
          >
            <div className="modalHead">
              <h2>
                {
                  {
                    history: "Lesson history",
                    diagnostics: "Diagnostics",
                    recap: "Lesson recap",
                  }[panel]
                }
              </h2>
              <button
                autoFocus
                aria-label="Close"
                onClick={() => setPanel(null)}
              >
                <X />
              </button>
            </div>
            {panel === "history" &&
              (dialog ? (
                dialog.length ? (
                  dialog.map((r: any) => (
                    <button
                      className="historyRow"
                      key={r.id}
                      onClick={() =>
                        act(async () =>
                          enter(await request("lessons/" + r.id + "/open")),
                        )
                      }
                    >
                      <FolderGit2 size={17} />
                      <span className="historyText">
                        <strong>{r.trackTitle || r.repo.split("/").pop()}</strong>
                        <small>{r.repo}</small>
                      </span>
                      <small>
                        {r.mode} · {r.head.slice(0, 8)}
                      </small>
                    </button>
                  ))
                ) : (
                  <p>Your pinned lessons will appear here.</p>
                )
              ) : (
                <p>Loading lessons…</p>
              ))}
            {panel === "diagnostics" &&
              (dialog ? (
                <>
                  <dl>
                    {dialog.runners.map((r: any) => (
                      <React.Fragment key={r.provider}>
                        <dt>{r.provider}</dt>
                        <dd>
                          {r.version} · {r.auth}
                        </dd>
                      </React.Fragment>
                    ))}
                    <dt>Unblocked</dt>
                    <dd>
                      {dialog.unblocked} ({dialog.via})
                    </dd>
                    <dt>Configured target</dt>
                    <dd>{dialog.target}</dd>
                    <dt>OpenAI voice</dt>
                    <dd>{dialog.voice}</dd>
                  </dl>
                  {l && (
                    <p>
                      Cache {l.metrics.hits} hits / {l.metrics.misses} misses ·
                      first board {l.metrics.firstBoardMs ?? "—"} ms · last turn{" "}
                      {l.metrics.turnMs ?? "—"} ms
                    </p>
                  )}
                </>
              ) : (
                <p>Checking CLI authentication and Unblocked read access…</p>
              ))}
            {panel === "recap" && l && (
              <>
                <label>
                  Agreed model
                  <textarea
                    value={recap}
                    onChange={(e) => setRecap(e.target.value)}
                    rows={7}
                  />
                </label>
                <label>
                  Open decisions and owners
                  <textarea
                    rows={3}
                    value={decisions}
                    onChange={(e) => setDecisions(e.target.value)}
                    placeholder="One open decision per line"
                  />
                </label>
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() =>
                      act(async () => {
                        const c = await request(path("recap"), {
                          recap,
                          version: recapVersion,
                          decisions: decisions
                            .split("\n")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                        setRV(c.version);
                      })
                    }
                  >
                    <Check size={15} />
                    Save edits
                  </button>
                  <button
                    disabled={
                      recap !== l.card.recap ||
                      decisions !== l.card.decisions.join("\n")
                    }
                    onClick={() =>
                      act(async () => {
                        const card = await request(path("export"));
                        const url = URL.createObjectURL(
                          new Blob([JSON.stringify(card, null, 2)], {
                            type: "application/json",
                          }),
                        );
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = "lesson-card.json";
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                      })
                    }
                  >
                    Export private card
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
