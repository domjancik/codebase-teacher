import { RecapOverview } from "./RecapOverview";
import { RepositoryText } from "./RepositoryLinks";
import { Conversation } from "./Conversation";
import { usePointerReveal } from "./usePointerReveal";
import { LessonSettings } from "./LessonSettings";
import { lessonFields, linkedLesson, linkedView, writeLocation } from "./location";
import {lessonProgress, learningSummary} from "../shared/progress";
import {LessonProgress} from "./LessonProgress";
import { InvestigationBoard } from "./Investigation";
import { definition } from "./glossary";
import { evidenceBasis } from "../shared/evidence";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { SaveConcept, type SelectionKey } from "./SaveConcept";
import { Inline, SpeechCaption } from "./Inline";
import { TeacherReply } from "./TeacherReply";
import {
  Activity,
  Monitor,
  Moon,
  Sun,
  ArrowRight,
  BookOpen,
  Lightbulb,
  ListMinus,
  Search,
  Bookmark,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  ClosedCaption,
  FileText,
  FolderGit2,
  GitBranch,
  History,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  RefreshCw,
  Square,
  X,
} from "lucide-react";
import type { Lesson, TargetInput, Provider } from "../shared/types";
import { request } from "./api";
import { watchLesson } from "./lesson-events";
import { setRepositoryLinks } from "./RepositoryLinks";
import { Target } from "./Target";
import { Board } from "./Board";
import { TeacherCustomizer } from "./TeacherCustomizer";
import { defaultTeacher, preferenceKey, readTeacher, type TeacherPreferences } from "./teacher-preferences";
import { Teacher, TeacherProfile, stateLabel, type TeacherState } from "./Teacher";
import { type Catalog, loadCatalog } from "./catalog";
import { LessonVoice, type SpokenCue, type Playback } from "./voice";
import "./style.css";
import "./narration.css";
import "./composer.css";
type Panel = "concepts" | "history" | "diagnostics" | "recap" | null;
const empty: TargetInput = {
  checkoutPath: null,
  pr: null,
  baseRef: null,
  headRef: null,
};
const progressText: Record<string, string> = {
  verifying: "Checking the answer against the sources…",
  retrieving: "Looking through the pinned sources…",
  composing: "Putting the answer together…",
};
function closingParagraph(text: string) {
  return text.replace(/```[\s\S]*?```/g, "").trim().split(/\n\s*\n/).at(-1);
}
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
function ThemePicker() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "system");
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <label className="themePicker" title={`Color theme · ${theme}`}>
      <Icon size={16} aria-hidden />
      <select aria-label="Color theme" value={theme} onChange={event => {
        const next = event.currentTarget.value;
        document.documentElement.dataset.theme = next;
        setTheme(next);
        try {
          localStorage.setItem("teacher.theme", next);
        } catch { /* Keep the selection for this page. */ }
      }}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

function App() {
  const narrow = useNarrow();
  const [teacher, setTeacher] = useState(readTeacher);
  const selectedVoice = useRef(teacher.voice);
  function saveTeacher(next: TeacherPreferences) {
    setTeacher(next);
    selectedVoice.current = next.voice;
    voice.current?.setVoice(next.voice);
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(next));
    } catch {
      setErr("Browser storage is unavailable. Teacher changes apply to this tab until reload.");
    }
  }
  const [floatChat, setFloatChat] = useState(() => {
    try { return localStorage.getItem("teacher.floatChat") === "on"; }
    catch { return false; }
  });
  const [hideChat, setHideChat] = useState(false);
  const floating = !narrow && floatChat;
  const [ready, setReady] = useState(false);
  const [lessonVersion, setLessonVersion] = useState(0);
  const [l, setLesson] = useState<Lesson | null>(null),
    [initial, setInitial] = useState(empty),
    [catalog, setCatalog] = useState<Catalog>({ repositories: [] }),
    [provider, setP] = useState<Provider>("codex"),
    [hasVoice, setHasVoice] = useState(false),
    [microphone, setMicrophone] = useState(false),
    [companion, setCompanion] = useState<string>(),
    [snapshot, setSnapshot] = useState<{ lesson: string; message: string; pending: boolean }>(),
    [setup, setSetup] = useState(true),
    [tab, setTab] = useState("board"),
    [openScene, setOpenScene] = useState<{ id: string } | null>(null),
    [panel, setPanel] = useState<Panel>(null),
    [dialog, setDialog] = useState<any>(null),
    [editingRecap, setEditingRecap] = useState(false),
    [recap, setRecap] = useState(""),
    [decisions, setDecisions] = useState(""),
    [proposal, setProposal] = useState<"accept" | "dismiss" | null>(null),
    [restoreVersion, setRestoreVersion] = useState<number>(),
    [recapVersion, setRV] = useState(0),
    [err, setErr] = useState(""),
    [reconnecting, setReconnecting] = useState(false),
    [draft, updateDraft] = useState(""),
    [firstAudioMs, setFirstAudioMs] = useState<number | null>(null),
    [playback, setPlayback] = useState<Playback | null>(null),
    [voiceStatus, setVS] = useState(""),
    [spokenCue, setSpokenCue] = useState<SpokenCue | null>(null),
    [listenOnly, setListenOnly] = useState(false),
    [hands, setHands] = useState(true),
    [revises, setRevises] = useState(""),
    [caption, setCaption] = useState(""),
    [captions, setCaptions] = useState(true),
    [reaction, setReaction] = useState<TeacherState | null>(null),
    [minimised, setMinimised] = useState(false),
    [width, setWidth] = useState(30);
  const [practice,setPractice]=useState<{
    id:string; topic:string; skill:string; lastRecall:number; due:number; recalls:number; path:string; result:string; at:number;
  }[]>([]);
  const current = useRef<Lesson | null>(null),
    voice = useRef<LessonVoice | null>(null),
    audioTimer = useRef<{ id: string; start: number } | null>(null),
    bookmark = useRef<Playback | null>(null),
    spoken = useRef(""),
    epoch = useRef(0),
    draftVersion = useRef(0),
    draftBeforeRevision = useRef(""),
    navigation = useRef(0),
    panelVersion = useRef(0),
    wasInvestigating = useRef(false),
    tangent = useRef<string | undefined>(undefined),
    composer = useRef<HTMLTextAreaElement>(null),
    // The microphone level feeds the 3D teacher through a ref, so a level
    // change does not re-render the app.
    level = useRef(0),
    seen = useRef({ lesson: "", message: "", scenes: 0 }),
    reactionTimer = useRef(0);
  function setDraft(value: React.SetStateAction<string>) {
    draftVersion.current++;
    updateDraft(value);
  }
  function reconcile(next: Lesson, version: number) {
    const existing = current.current;
    if (version !== epoch.current || existing?.id !== next.id || existing.seq > next.seq) return false;
    update(next);
    return true;
  }
  async function openLesson(url: string, body?: object) {
    const version = ++navigation.current;
    const next = await request<Lesson>(url, body);
    if (version === navigation.current) enter(next);
  }
  const linkLibrary = useRef<{catalog:Catalog; fallback:Record<string,string>} | undefined>(undefined);
  function update(next: Lesson) {
    const id = next.target.track?.pack?.id ?? next.target.knowledgePack?.id;
    const library = linkLibrary.current;
    if (library && next.id !== current.current?.id)
      setRepositoryLinks(id ? library.catalog.packs?.find(p=>p.id===id)?.links ?? {} : library.fallback);
    current.current = next;
    setLesson(next);
    setP(next.provider);
  }
  function disconnect() {
    voice.current?.close();
    voice.current = null;
    setPlayback(null);
    audioTimer.current = null;
    setVS("");
    setSpokenCue(null);
    setHands(true);
    setListenOnly(false);
    level.current = 0;
  }
  function enter(next: Lesson, params?: URLSearchParams) {
    tangent.current = undefined;
    const requested = params?.get("tab");
    const selected = requested==="chat" || requested==="board" ? requested :
      next.target.mode === "Explain" && !next.messages.at(-1)?.reviewId ? "board" : "chat";
    if(params) next = {...next,view:linkedView(next,params)};
    if(!params) writeLocation({panel:undefined});
    writeLocation({lesson:next.id,tab:selected,report:next.investigation?.reports.find(r=>r.id===params?.get("report"))?.id},
      params || current.current?.id===next.id && !setup ? "replace":"push");
    disconnect();
    epoch.current++;
    setLessonVersion(epoch.current);
    navigation.current++;
    setReconnecting(false);
    update(next);
    try { localStorage.setItem("teacher.lesson", next.id); } catch { /* URL remains usable in private browsing. */ }
    setSetup(false);
    setOpenScene(null);
    setTab(selected);
    setPanel(null);
    setErr("");
    setRevises("");
    setDraft("");
    setCaption("");
    spoken.current = "";
    bookmark.current = null;
    audioTimer.current = null;
    setFirstAudioMs(null);
  }
  async function restoreLocation() {
    const version=++navigation.current;
    const params=new URLSearchParams(location.search);
    epoch.current++;
    panelVersion.current++;
    disconnect();
    current.current=null;
    setLesson(null);
    setPanel(null);
    setSetup(true);
    setReconnecting(false);
    setErr("");
    setReady(false);
    try {
      let previous=null;
      try { previous=localStorage.getItem("teacher.lesson"); } catch { /* Storage can be disabled. */ }
      const id=linkedLesson(params,previous);
      const next=id ? await request<Lesson>("lessons/"+encodeURIComponent(id)+"/open") : null;
      if(version!==navigation.current)return;
      if(next) enter(next,params);
      else writeLocation({setup:"1"});
      const p=params.get("panel");
      if(p==="history" || p==="diagnostics" || (next && (p==="concepts" || p==="recap")))
        void act(()=>openPanel(p,next));
      setReady(true);
    } catch(e) {
      if(version!==navigation.current)return;
      writeLocation({setup:"1"},"replace");
      setErr((e as Error).message);
      setReady(true);
    }
  }
  useEffect(()=>{
    if (!ready) return;
    if (!setup && l) lessonFields(l.id,{tab,panel:panel??undefined});
    else if(new URLSearchParams(location.search).has("setup")) writeLocation({panel:panel??undefined});
  },[ready,setup,l?.id,tab,panel]);
  useEffect(() => {
    const navigate=()=>void restoreLocation();
    let mounted=true;
    void (async () => {
      try {
        const [c, cat] = await Promise.all([request("config"), loadCatalog()]);
        if(!mounted)return;
        linkLibrary.current = {catalog:cat,fallback:c.links ?? {}};
        setRepositoryLinks(c.links);
        setCatalog(cat);
        setInitial(c.target);
        setP(c.provider);
        setHasVoice(c.voice);
        setMicrophone(c.microphone ?? c.voice);
        setCompanion(c.companion);
        window.addEventListener("popstate",navigate);
        await restoreLocation();
      } catch (e) {
        setErr((e as Error).message);
        setReady(true);
      }
    })();
    return () => {mounted=false;window.removeEventListener("popstate",navigate);disconnect();};
  }, []);
  useEffect(() => {
    if (!l || setup) return;
    const version = epoch.current;
    return watchLesson(l.id, {
      started: (id) => {
        if (version !== epoch.current) return;
        setFirstAudioMs(null);
        audioTimer.current = voice.current ? {id, start: performance.now()} : null;
      },
      reconnecting: (pending) => {
        if (version === epoch.current) setReconnecting(pending);
      },
      received: (next, event) => {
        const previous = current.current;
        if (!reconcile(next, version)) return;
        if(next.investigation && !previous?.investigation){setRevises("");setOpenScene(null);}
        const latest = next.messages.at(-1);
        if (latest?.reviewId && latest.id !== previous?.messages.at(-1)?.id) setTab("chat");
        const session = voice.current;
        if (!session) return;
        const partial = next.partial;
        const message = partial ?? next.messages.at(-1);
        const completed = event.type === "completed" && message?.id === event.turnId;
        const recovered = previous?.active === message?.id ||
          (previous && next.seq > previous.seq && previous.messages.at(-1)?.id !== message?.id);
        const ready = event.type !== "reopened" && !(previous?.investigation && !next.investigation) && !next.active && next.state !== "error" && (completed || recovered);
        session.cancelPartialUnless(partial?.id ?? (ready ? message?.id : undefined));
        const starting = !partial && (previous?.active !== next.active ||
          (event.type === "started" && event.turnId === next.active));
        const prompt = starting && message?.role === "learner"
          ? next.messages.slice().reverse().find(m => m.role === "teacher" && !m.superseded && !m.failure)?.text
          : undefined;
        session.workingTurn(next.active, starting, prompt, message?.role === "learner" ? message.text : "");
        if (message?.role !== "teacher" || message.superseded) return;
        if (partial || (ready && spoken.current !== message.id)) {
          if (!partial) spoken.current = message.id;
          session.follow(message.id, message.text, !!partial);
        }
      },
      unavailable: (error) => {
        if (version !== epoch.current) return;
        epoch.current++;
        disconnect();
        setReconnecting(false);
        setPanel(null);
        setErr(error.message);
        current.current = null;
        setLesson(null);
        writeLocation({setup:"1"},"replace");
        setSetup(true);
      },
    });
  }, [l?.id, setup, lessonVersion]);
  useEffect(() => {
    const opening = !!l?.investigation;
    const id = opening !== wasInvestigating.current && tangent.current;
    if (l && !opening && wasInvestigating.current) lessonFields(l.id, {report:undefined});
    wasInvestigating.current = opening;
    if (id) {
      const target = document.getElementById((l?.investigation ? "reply-" : "tangent-") + id);
      if (!l?.investigation) tangent.current = undefined;
      if (target) {
        target.scrollIntoView({ block: "center" });
        target.focus({ preventScroll: true });
        return;
      }
    }
  }, [l?.messages.length, l?.partial?.id, !!l?.investigation]);
  // Short reactions to what just happened: a verdict on the learner's answer,
  // or a new scene on the board. Opening a lesson does not trigger one.
  useEffect(() => {
    if (!l || setup) return;
    const m = l.messages.at(-1),
      before = seen.current;
    let next: TeacherState | null = null;
    if (before.lesson === l.id) {
      const verdicts =
        m?.role === "teacher" && m.id !== before.message
          ? (m.assessments ?? [])
          : [];
      if (verdicts.some((a) => a.status === "conflicting")) next = "concerned";
      else if (
        verdicts.length &&
        verdicts.every((a) => a.status === "supported")
      )
        next = "happy";
      else if (l.board.length > before.scenes) next = "pointing";
    }
    seen.current = {
      lesson: l.id,
      message: m?.id ?? "",
      scenes: l.board.length,
    };
    if (!next) return;
    setReaction(next);
    clearTimeout(reactionTimer.current);
    reactionTimer.current = window.setTimeout(
      () => setReaction(null),
      next === "happy" ? 2200 : 3200,
    );
  }, [l?.id, l?.messages.at(-1)?.id, l?.board.length, setup]);
  useEffect(() => () => clearTimeout(reactionTimer.current), []);
  useEffect(() => {
    let held = false;
    function release() {
      held = false;
      if (!hands) voice.current?.releasePushToTalk();
    }
    function key(e: KeyboardEvent) {
      if (e.type === "keyup") {
        if (held && (e.code === "Space" || e.key === "Alt")) release();
        return;
      }
      if (document.querySelector(".teacherEditor[open]")) return;
      if (e.key === "Escape") {
        release();
        if(document.querySelector(".preferences:popover-open"))return;
        setPanel(null);
        voice.current?.stopSpeech();
      }
      if (e.code === "Space" && e.altKey && !hands && voice.current && !e.repeat) {
        e.preventDefault();
        held = true;
        voice.current.listen(true);
      }
    }
    function visibility() {
      if (document.hidden) release();
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      release();
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [hands]);
  const path = (suffix: string) => "lessons/" + l?.id + "/" + suffix;
  async function act(fn: () => Promise<unknown>) {
    const version = epoch.current;
    setErr("");
    try {
      await fn();
    } catch (e) {
      if (version === epoch.current) setErr((e as Error).message);
    }
  }
  function switchView(destination:"reports"|"resume", reportId?: string){
    if(destination==="reports") tangent.current = reportId;
    else if(tangent.current) setTab("chat");
    const version=epoch.current;
    voice.current?.stopSpeech();
    void act(async()=>{
      try {
        const next = await request<Lesson>(path(destination),{});
        if (reconcile(next,version) && destination==="reports") setTab("board");
      } catch (error) {
        if (version === epoch.current && destination==="reports") tangent.current = undefined;
        throw error;
      }
    });
  }
  function boardContext() {
    const params=new URLSearchParams(location.search);
    const lesson = current.current;
    const view = lesson && !lesson.investigation ? linkedView(lesson, params) : undefined;
    return {view, visibleScene:view?.scene, scenario:view?.scenario, report:params.get("report") ?? undefined};
  }
  async function command(action: string, text = "") {
    if (!l) return;
    const version = epoch.current, submitted = draftVersion.current;
    voice.current?.stopSpeech();
    await request(path("turn"), {
      text,
      action,
      ...boardContext(),
      revises: action === "answer" ? revises || undefined : undefined,
    });
    if (epoch.current !== version || draftVersion.current !== submitted || !["answer","investigate"].includes(action) || text !== draft.trim()) return;
    setRevises("");
    setDraft(revises ? draftBeforeRevision.current : "");
    setCaption("");
  }
  async function changeConcept({messageId, cue, start, term}: SelectionKey, remove = false) {
    const version = epoch.current;
    reconcile(await request(path("concepts"), {messageId, cue, start, term, remove}), version);
  }
  async function setPacing(settings: Pick<Lesson,"pace"|"checks">) {
    const version = epoch.current;
    const before = current.current;
    if (!before) return;
    const pending = {...before, ...settings};
    update(pending);
    try {
      reconcile(await request(path("pace"), settings), version);
    } catch (error) {
      if (current.current === pending) update(before);
      throw error;
    }
  }
  async function teach(text:string) {
    voice.current?.stopSpeech();
    await request(path("turn"), {action:"answer", text, ...boardContext()});
  }
  React.useLayoutEffect(()=>{
    const box=composer.current;
    if(!box)return;
    const resize=()=>{box.style.height="auto";box.style.height=box.scrollHeight+"px";};
    resize();
    let width=box.clientWidth;
    const observer=new ResizeObserver(()=>{
      if(box.clientWidth!==width){width=box.clientWidth;resize();}
    });
    observer.observe(box);
    return ()=>observer.disconnect();
  },[draft,l?.id,setup]);
  function submit() {
    if (!draft.trim() || setup) return;
    void act(() => command("answer", draft.trim()));
  }
  async function openPanel(p: Panel, lesson=l) {
    const version = ++panelVersion.current;
    setPanel(p);
    setDialog(null);
    setErr("");
    if (p === "history" || p === "diagnostics") {
      const next = await request(p === "history" ? "lessons" : "diagnostics?provider=" + (lesson?.provider??provider));
      if (panelVersion.current === version) setDialog(next);
    }
    if (p === "recap" && lesson) {
      setEditingRecap(false);
      setRecap(lesson.card.recap);
      setDecisions(lesson.card.decisions.join("\n"));
      setRV(lesson.card.version);
      setProposal(null);
      setRestoreVersion(undefined);
      setPractice([]);
      const items = await request("lessons/"+lesson.id+"/practice");
      if (version === panelVersion.current && current.current?.id===lesson.id)
        setPractice(Array.isArray(items) ? items : []);
    }
  }
  function target(recommendation?: {repo:string; track:string; pack?:string}) {
    writeLocation({setup:"1", ...recommendation, revision:recommendation ? "head" : undefined},"push");
    disconnect();
    if (l?.active) void request(path("cancel"), {});
    epoch.current++;
    navigation.current++;
    setReconnecting(false);
    setSetup(true);
    setTab("board");
  }
  async function toggleVoice(playbackOnly = false, l = current.current, context?: AudioContext) {
    if (voice.current) {
      disconnect();
      return;
    }
    if (!l) return;
    setListenOnly(playbackOnly);
    setVS("Connecting…");
    const session = new LessonVoice(
      l.id,
      (text) => {
        if (voice.current === session) setCaption(text);
      },
      (text) => {
        if (voice.current !== session || current.current?.id !== l.id) return;
        setCaption("");
        void request("lessons/" + l.id + "/turn", { action: "answer", text, ...boardContext() })
          .catch((error) => {
            if (voice.current !== session || current.current?.id !== l.id) return;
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
      (v) => {
        level.current = Math.min(1, v * 5);
      },
      (cue) => {
        if (voice.current !== session) return;
        setSpokenCue(cue);
        const timer = audioTimer.current;
        if (timer && timer.id === cue?.messageId) {
          setFirstAudioMs(Math.round(performance.now() - timer.start));
          audioTimer.current = null;
        }
      },
      (progress) => {
        if (voice.current !== session) return;
        if (progress) bookmark.current = progress;
        setPlayback(progress);
      },
    );
    session.setVoice(selectedVoice.current);
    voice.current = session;
    try {
      await session.open(playbackOnly, context);
      const lesson = current.current;
      const m = lesson?.partial ?? lesson?.messages.at(-1);
      if (voice.current === session && m?.role === "teacher" && !m.superseded && lesson?.state !== "error") {
        const saved = bookmark.current;
        if (saved) session.setRate(saved.rate);
        if (!lesson?.partial) spoken.current = m.id;
        if (saved?.messageId === m.id && saved.finished) session.restore(m.id, m.text, saved);
        else await session.speak(m.id, m.text, saved?.messageId === m.id ? saved.index : 0, !!lesson?.partial);
      }
    } catch (e) {
      if (voice.current === session) disconnect();
      throw e;
    }
  }
  const mouthOpening = useCallback(() => voice.current?.mouthOpening() ?? 0, []);
  const seekSentence = useCallback((messageId: string, index: number) => {
    const lesson = current.current;
    const partial = lesson?.partial?.id === messageId;
    const message = partial ? lesson?.partial : lesson?.messages.find(m => m.id === messageId);
    if (message?.role === "teacher" && !message.superseded)
      void voice.current?.speak(message.id, message.text, index, partial);
  }, []);
  const active = !!l && !setup,
    busy = active && !!l.active,
    stopTurn = busy && !draft.trim(),
    track = active ? l.target.track : undefined,
    repoName = active ? l.target.repo.split("/").pop() : "",
    base: TeacherState =
      voiceStatus === "Speaking"
        ? "speaking"
        : busy
          ? l.phase === "retrieving"
            ? "searching"
            : "thinking"
          : voiceStatus === "Listening"
            ? "listening"
            : active && l.state === "error"
              ? "error"
              : active && draft.trim()
                ? "attentive"
                : active
                  ? "ready"
                  : "standby",
    teacherState = busy || voiceStatus === "Speaking" ? base : (reaction ?? base),
    status =
      voiceStatus === "Speaking"
        ? voiceStatus
        : busy
          ? stateLabel[base]
          : voiceStatus || stateLabel[teacherState],
    progress = busy ? (progressText[l.phase ?? ""] ?? "Working on it…") : "",
    lastTeacher = active
      ? l.messages.filter((m) => m.role === "teacher" && !m.superseded).at(-1)
      : undefined,
    closing = lastTeacher && closingParagraph(lastTeacher.text),
    said = progress || (closing ? <Inline text={closing} /> : "Ask me about anything in this revision."),
    captioned = active && !!voiceStatus && captions,
    // Retain the sentence independently of the live pointer. Ending playback
    // releases the board and chat highlight without discarding the question.
    held = !spokenCue && !busy && (playback?.finished || playback?.paused) ? playback : null,
    cue = spokenCue ?? held,
    source = cue?.messageId && l
      ? l.partial?.id === cue.messageId ? l.partial
        : l.messages.find(m => m.id === cue.messageId && !m.superseded)
      : undefined,
    formatted = React.useMemo(() => source && cue
      ? <SpeechCaption text={source.text} index={cue.index} /> : undefined,
      [source?.text, cue?.index]),
    liveCaption = (spokenCue && (formatted ?? spokenCue.text)) || caption || progress,
    captionText = liveCaption || formatted || said,
    presented = active && !narrow && !minimised;
  usePointerReveal(active && !narrow);
  function tangentLinks(after?: string) {
    const links = l?.tangents?.filter(t => t.after === after);
    if (!links?.length) return null;
    return <div role="group" className="tangents" aria-label="Saved investigation">
      <strong><GitBranch size={14}/> Investigation</strong>
      {links.map(t => <button key={t.id} id={"tangent-"+t.id}
        disabled={busy || !!revises} onClick={()=>switchView("reports",t.id)}>
        <span>{t.status && t.status + " · "}{t.title}</span><ArrowRight size={15}/>
      </button>)}
    </div>;
  }
  const checklist=active && !l.investigation ? lessonProgress(l) : undefined;
  const advance = () => void act(() => teach("Continue"));
  const showRecap = () => void act(() => openPanel("recap"));
  const completed = checklist && !checklist.next;
  const tracks = (catalog.packs?.find(p=>p.id===track?.pack?.id)?.repositories ?? catalog.repositories).find(r => r.id === track?.repositoryId)?.tracks ?? [];
  const index = tracks.findIndex(t => t.id === track?.trackId);
  const recommended = tracks[index + 1] ?? tracks.find(t => t.id !== track?.trackId);
  const progressView=checklist && <LessonProgress key={l?.id} progress={checklist} busy={busy}
    summary={completed && l ? learningSummary(l,checklist.topics) : undefined}
    recommendation={recommended?.title}
    chooseTrack={()=>target(recommended && track ? {repo:track.repositoryId,track:recommended.id,pack:track.pack?.id} : undefined)}
    advance={advance}/>;
  const micToggle = (
    <>
    {(!voiceStatus || listenOnly) && (
      <button
        className="listenOnly"
        title={listenOnly ? "Stop listening" : "Listen only"}
        aria-pressed={listenOnly}
        disabled={!hasVoice}
        onClick={() => act(() => toggleVoice(true))}
      >
        <Headphones size={16} />
        <span>{listenOnly ? "Stop audio" : "Listen only"}</span>
      </button>
    )}
    {!listenOnly && microphone && <button
      className="micAction"
      aria-label={voiceStatus ? "Disconnect microphone" : "Connect microphone"}
      title={voiceStatus ? "Disconnect microphone" : "Connect microphone"}
      disabled={!hasVoice}
      onClick={() => act(() => toggleVoice())}
    >
      {voiceStatus ? <MicOff size={16} /> : <Mic size={16} />}
      {!narrow&&<span>{voiceStatus?"End voice":"Talk"}</span>}
    </button>}
    </>
  );
  const controls = playback && (
    <div className="narration" role="group" aria-label="Narration">
      {!playback.finished && (
        <button
          title={playback.paused ? "Resume narration" : "Pause narration"}
          onClick={() => playback.paused ? voice.current?.resume() : voice.current?.pause()}
        >
          {playback.paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      )}
      <button title="Replay full reply" onClick={() => voice.current?.replay()}>
        <RotateCcw size={15} />
      </button>
      <select aria-label="Narration speed" value={playback.rate} onChange={e => voice.current?.setRate(+e.target.value)}>
        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
      </select>
    </div>
  );
  const docked = active && !l.investigation && l.board.length>0 && (narrow ? tab==="board" : !minimised);
  const statusChip = (
    <small className="status">
      <i className="dot" />
      <span>
        {!narrow && teacher.name !== defaultTeacher.name && (
          <bdi className="teacherName" title={teacher.name}>{teacher.name}</bdi>
        )}
        {status}
      </span>
    </small>
  );
  return (
    <TeacherProfile.Provider value={teacher}>
    <div
      className="app"
      style={{ "--rail": width + "%" } as React.CSSProperties}
    >
      {active && !panel && <SaveConcept key={l.id} save={key => act(() => changeConcept(key))} />}
      <header className="top">
        <div className="brand">
          <img src="/favicon.svg" width="34" height="34" alt="" />
          <b>Codebase Teacher</b>
        </div>
        {active && (
          <>
            <button
              className="lesson"
              onClick={()=>target()}
              title="Start another lesson: change system, track or revision"
            >
              <b>{track ? track.title : repoName}</b>
              {track && <span>{repoName}</span>}
              <code>{l.target.head.slice(0, 7)}</code>
              <em>Change</em>
              <ChevronDown size={14} />
            </button>
            <span className="modeTag">{l.target.mode}</span>
          </>
        )}
        <nav>
          <ThemePicker />
          <TeacherCustomizer hasVoice={hasVoice} onSave={saveTeacher} beginPreview={() => voice.current?.beginPreview()} />
          {active && !narrow && <>
            <button aria-label={floating ? "Dock chat" : "Float chat"}
              title={floating ? "Dock chat" : "Float chat over board"}
              aria-pressed={floating} onClick={()=>{
                setHideChat(false);
                setFloatChat(!floating);
                try { localStorage.setItem("teacher.floatChat", floating ? "off" : "on"); } catch {}
              }}>
              <MessageSquare size={15}/><span>{floating ? "Dock chat" : "Float chat"}</span>
            </button>
            {floating && <button onClick={()=>setHideChat(!hideChat)}>{hideChat ? "Show chat" : "Hide chat"}</button>}
          </>}
          {active && <button aria-label="Saved concepts" title="Select a term in a teacher reply to save it for later"
            onClick={() => act(() => openPanel("concepts"))}>
            <Bookmark size={15} fill={l.concepts?.length ? "currentColor" : "none"} />
            <span>Saved concepts{l.concepts?.length ? " · " + l.concepts.length : ""}</span>
          </button>}
          {active && (
            <button
              aria-label="Lesson recap"
              onClick={() => act(() => openPanel("recap"))}
            >
              <FileText size={15} />
              <span>Lesson recap</span>
            </button>
          )}
          <button
            aria-label="Lesson history"
            onClick={() => act(() => openPanel("history"))}
          >
            <History size={15} />
            <span>Lesson history</span>
          </button>
          <button
            aria-label="Diagnostics"
            title="Diagnostics"
            onClick={() => act(() => openPanel("diagnostics"))}
          >
            <Activity size={16} />
          </button>
        </nav>
      </header>
      {!ready ? (
        <div className="opening">Opening workspace…</div>
      ) : setup || !l ? (
        <Target
          initial={initial}
          catalog={catalog}
          provider={provider}
          onProvider={setP}
          microphone={microphone}
          hasVoice={hasVoice}
          onStart={(lesson, audio, context) => {
            enter(lesson);
            if (audio !== "text") void act(() => toggleVoice(audio === "listen", lesson, context));
          }}
        />
      ) : (
        <>
          {narrow && (
            <div className="strip presence" data-state={teacherState}>
              <div className="stripFigure">
                <Teacher state={teacherState} level={level} mouthOpening={mouthOpening} />
              </div>
              <div className="stripIdentity">
                <strong dir="auto" title={teacher.name}>{teacher.name}</strong>
                {statusChip}
              </div>
              {/* Voice stays reachable from both tabs on a narrow screen. */}
              <div className="stripTools">
                {voiceStatus && (
                  <button
                    title="Captions"
                    aria-pressed={captions}
                    onClick={() => setCaptions(!captions)}
                  >
                    <ClosedCaption size={16} />
                  </button>
                )}
                {micToggle}
              </div>
              {controls}
            </div>
          )}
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
          <main className={"split mobile-" + tab + (floating ? " floatingChat" : "") + (floating && hideChat ? " chatHidden" : "")}>
            <aside className="rail" tabIndex={floating ? -1 : undefined}
              onClick={e => {
                if (floating && !(e.target as HTMLElement).closest("button,a,textarea,input,select,summary") && !window.getSelection()?.toString())
                  e.currentTarget.focus({preventScroll:true});
              }}>
              {progressView}
              <Conversation key={l.id+":"+!!l.investigation} messages={l.partial ? [...l.messages, l.partial] : l.messages}>
                {tangentLinks()}
                {(l.partial ? [...l.messages, l.partial] : l.messages).map((m) => (
                  <React.Fragment key={m.id}>
                  <article id={"reply-"+m.id} tabIndex={-1}
                    className={
                      "message " + m.role + (m.superseded ? " superseded" : "") + (m.role === "teacher" && m.text.endsWith("?") ? " hasCheck" : "")
                    }
                    data-partial={m.id === l.partial?.id || undefined}
                  >
                    <span className="srOnly">
                      {m.role === "teacher" ? teacher.name : "You"}
                    </span>
                    {m.superseded && <small>Superseded</small>}
                    {m.reviewId && <small>Recall check</small>}
                    {m.role === "teacher" ? (
                      <TeacherReply concepts={l.concepts} messageId={m.id} text={m.text} cue={spokenCue?.messageId === m.id ? spokenCue.index : undefined}
                        onSeek={voiceStatus && voiceStatus !== "Connecting…" && !m.superseded && l.state !== "error"
                          ? seekSentence
                          : undefined} />
                    ) : (
                      <p><RepositoryText text={m.text}/></p>
                    )}
                    {m.extended && <small>You can ask to explore any of these points in more detail.</small>}
                    {m.sceneId && l.board.some((s) => s.id === m.sceneId && (s.type === "graph" || s.flow) && m !== l.partial) && (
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
                          const source=l.investigation?.reports.find(r=>r.id===m.id)?.sources.find(s=>s.id===id);
                          const e = source ?? l.evidence.find((x) => x.id === id);
                          return (
                            e && (
                              <div key={id}>
                                <small>{evidenceBasis(e)} · {e.repository && e.repository.split("/").at(-1)+" · "}</small>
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
                    {!l.investigation && !m.superseded &&
                      m.id ===
                        l.messages
                          .filter((x) => x.role === "learner" && !x.superseded)
                          .at(-1)?.id && (
                        <button
                          className="editReply"
                          onClick={() => {
                            if(!revises)draftBeforeRevision.current=draft;
                            setDraft(m.text);
                            setRevises(m.id);
                            composer.current?.focus();
                          }}
                        >
                          Revise answer
                        </button>
                      )}
                  </article>
                  {tangentLinks(m.id)}
                  </React.Fragment>
                ))}
                {busy && !l.partial && <p className="thinking">{progress}</p>}
              </Conversation>
              <div className="composeArea">
                <div className="lessonActions" role="group" aria-label="Lesson actions">
                  {l.investigation ? <>
                    <strong><Search size={15}/> Investigating</strong>
                    {narrow&&<button onClick={()=>setTab("board")}>View report</button>}
                    <button className="advance" onClick={()=>switchView("resume")}>Resume lesson <ArrowRight size={14}/></button>
                  </> : <>
                    {l.target.mode==="Explain" ? <>
                      <button disabled={busy} onClick={()=>act(()=>teach("Explain that more simply, one idea at a time."))}><ListMinus/>Simplify</button>
                      <button disabled={busy} onClick={()=>act(()=>teach("Show me one concrete example of this idea."))}><Lightbulb/>Example</button>
                    </> : <>
                      <button onClick={()=>act(()=>command("hint"))} aria-label="Give me a hint"><Lightbulb/>Hint</button>
                      <button onClick={()=>act(()=>command("explain"))} aria-label="Explain it first"><BookOpen/>Explain</button>
                      <button onClick={()=>act(()=>command("skip"))}>Skip</button>
                    </>}
                    <button className="inspectAction" disabled={busy||!!revises||track?.sources?.investigate.length===0} title={track?.sources?.investigate.length===0?"No investigation sources for this track":draft.trim()?"Investigate your draft against pinned code":"Check the current topic against pinned code"} onClick={()=>act(()=>command("investigate",draft.trim()))}><Search/>Investigate</button>
                    {!!l.reportCount&&<button className="pastReports" title="Saved reports" aria-label={"Reports ("+l.reportCount+")"} disabled={busy||!!revises} onClick={()=>switchView("reports")}><FileText/>{l.reportCount}</button>}
                    {l.target.mode === "Explain" && (
                      <button className="advance" disabled={busy} onClick={completed ? showRecap : advance}
                        title={checklist?.next}>
                        {completed ? "View recap" : "Continue"} <ArrowRight/>
                      </button>
                    )}
                  </>}
                </div>
                {!l.active && (l.state === "error" || l.state === "interrupted" ||
                  l.messages.at(-1)?.role === "learner") && (
                  <button className="outline" onClick={() => act(() => command("retry"))}>
                    {l.messages.at(-1)?.role === "learner" ? "Retry unanswered message" : "Retry turn"}
                  </button>
                )}
                <div className="composer">
                  {revises&&<div className="revisionNote">Revising your answer<button onClick={()=>{setRevises("");setDraft(draftBeforeRevision.current);composer.current?.focus()}}>Cancel</button></div>}
                  <textarea
                    rows={1}
                    ref={composer}
                    aria-label="Message to teacher"
                    placeholder={l.investigation?"Ask about the evidence…":"Ask your teacher…"}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        submit();
                      }
                    }}
                  />
                  <div className="composeTools">
                    {!narrow && micToggle}
                    {voiceStatus && !listenOnly && !hands && (
                      <button
                        className="outline"
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          voice.current?.listen(true);
                        }}
                        onPointerUp={() => voice.current?.releasePushToTalk()}
                        onPointerCancel={() => voice.current?.releasePushToTalk()}
                        onLostPointerCapture={() => voice.current?.releasePushToTalk()}
                        onKeyDown={e=>{if(e.key===" "||e.key==="Enter"){e.preventDefault();voice.current?.listen(true)}}}
                        onKeyUp={e=>{if(e.key===" "||e.key==="Enter")voice.current?.releasePushToTalk()}}
                        onBlur={()=>voice.current?.releasePushToTalk()}
                        title="Alt+Space"
                      >
                        Hold to talk
                      </button>
                    )}
                    <LessonSettings lesson={l} provider={provider} onPace={change=>void act(()=>setPacing(change))}
                      onProvider={p=>{
                        voice.current?.stopSpeech();
                        const version=epoch.current;
                        void act(async()=>{reconcile(await request(path("provider"),{provider:p}),version);});
                      }}/>
                    <button
                      className={stopTurn?"send stopping":"send"}
                      title={stopTurn?"Stop turn":"Send (Enter) · New line (Shift+Enter)"}
                      aria-label={stopTurn ? "Stop turn" : "Send message"}
                      disabled={!busy && !draft.trim()}
                      onClick={() =>
                        stopTurn
                          ? act(async () => {
                              voice.current?.stopSpeech();
                              await request(path("cancel"), {});
                            })
                          : submit()
                      }
                    >
                      {stopTurn ? <Square size={13} /> : <ArrowUp size={19} strokeWidth={2.4}/>}
                    </button>
                  </div>
                </div>
                {voiceStatus && (
                  <div className="voiceTools">
                    {!narrow && controls}
                    {!listenOnly && <label>
                      <input
                        type="checkbox"
                        checked={hands}
                        onChange={(e) => {
                          setHands(e.target.checked);
                          voice.current?.setHandsFree(e.target.checked);
                        }}
                      />{" "}
                      Hands-free
                    </label>}
                    <button
                      onClick={() => setCaptions(!captions)}
                      aria-pressed={captions}
                    >
                      <ClosedCaption size={14} />
                      Captions
                    </button>
                  </div>
                )}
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
                      24,
                      Math.min(42, width + (e.key === "ArrowLeft" ? -1 : 1)),
                    ),
                  );
              }}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  setWidth(
                    Math.max(
                      24,
                      Math.min(42, (e.clientX / window.innerWidth) * 100),
                    ),
                  );
              }}
            />
            <section className={"board" + (presented ? " presented" : "")}>
              {narrow && progressView}
              <div className="boardScroll">
                {l.investigation?<InvestigationBoard initialReport={tangent.current} key={lessonVersion} lesson={l} resume={()=>switchView("resume")}/>:<>
                <details className="subject" open={!l.board.length}>
                  <summary>{track?.title??repoName}{l.target.prTitle && " · "+l.target.prTitle} · {l.context}</summary>
                  <h1>{track ? track.title : repoName}</h1>
                  {track && !l.board.length && <p>{track.description}</p>}
                  <div className="meta">
                    <span>
                      {repoName} ·{" "}
                      {l.target.pr ? <a href={l.target.pr} target="_blank" rel="noreferrer">Open pull request ↗</a> : <code>{l.target.input.headRef}</code>}
                    </span>
                    <span>{l.context}</span>
                  </div>
                  {track && track.paths.length > 0 && (
                    <details className="trackSources"><summary>Track sources</summary>
                    <ul className="trackPaths meta" aria-label="Track paths">
                      {track.paths.map((p) => (
                        <li key={p}>
                          <code>{p}</code>
                        </li>
                      ))}
                    </ul></details>
                  )}
                  <div className="actions">
                    <button
                      onClick={() => act(() => request(path("refresh"), {}))}
                    >
                      <RefreshCw size={13} />
                      Check revision
                    </button>
                    {l.latest && (
                      <button
                        onClick={() =>
                          act(() => openLesson(path("latest"), {}))
                        }
                      >
                        Switch to latest
                      </button>
                    )}
                    <button
                      onClick={() =>
                        act(() =>
                          command(
                            "research",
                            draft || "Research the rationale for this change.",
                          ),
                        )
                      }
                    >
                      <CircleHelp size={13} />
                      Research context
                    </button>
                  </div>
                </details>
                <Board key={lessonVersion} l={l} openScene={openScene} seek={voiceStatus?seekSentence:undefined} onInterrupt={()=>voice.current?.stopSpeech()} spokenCue={spokenCue} caption={captioned && docked && liveCaption}
                  restingCaption={captioned && docked && !liveCaption && formatted}
                  teacher={docked && !narrow && <div className="lessonTeacher presence" data-state={teacherState}>
                    <div className="floatingFigure"><Teacher state={teacherState} level={level} mouthOpening={mouthOpening}/></div>
                    <button onClick={()=>setMinimised(true)} title="Minimise the teacher" aria-label="Minimise the teacher"><Minimize2 size={14}/></button>
                    {statusChip}
                  </div>}
                  onWalk={(visibleScene,scenario)=>{
                    voice.current?.stopSpeech();
                    void act(()=>request(path("turn"),{action:"answer",text:"Walk me through this diagram.",visibleScene,scenario}));
                  }}
                  onAsk={(scene, step, label, expand) => {
                    voice.current?.stopSpeech();
                    const text = expand
                      ? "Draw a detailed diagram of " + label + " and its connections."
                      : "Explain " + label + " in the current flow.";
                    void act(() => request(path("turn"), {action:"explain", text, focus:{scene, step, expand}}));
                    if (!expand && narrow) setTab("chat");
                  }} /></>}
              </div>
              {!narrow && !docked && (
                <div
                  className={"presenter presence" + (minimised ? " min" : "")}
                  data-state={teacherState}
                >
                  <button
                    className="presenterFigure"
                    onClick={() => setMinimised(!minimised)}
                    title={minimised ? "Show the teacher" : "Minimise the teacher"}
                    aria-label={
                      minimised ? "Show the teacher" : "Minimise the teacher"
                    }
                  >
                    <Teacher state={teacherState} level={level} mouthOpening={mouthOpening} />
                  </button>
                  {minimised ? (
                    statusChip
                  ) : (
                    <div className="bubble">
                      <div className="bubbleHead">
                        {statusChip}
                        <button onClick={() => setMinimised(true)}>
                          <Minimize2 size={13} />
                          Minimise
                        </button>
                      </div>
                      {captioned ? (
                        <div className="captions" aria-live="polite">
                          {captionText}
                        </div>
                      ) : (
                        <p className="bubbleText">{said}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </main>
          {captioned && !presented && !docked && (
            <div className="captions captionBar" aria-live="polite">
              {captionText}
            </div>
          )}
        </>
      )}
      {reconnecting && !err && <div className="toast" role="status">Reconnecting to the lesson…</div>}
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
            className={panel === "recap" ? "modal recapModal" : "modal"}
            role="dialog"
            aria-modal="true"
            aria-label={panel}
          >
            <div className="modalHead">
              <h2>
                {
                  {
                    concepts: "Saved concepts",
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
            {panel === "concepts" && l && <>
              <p>Select a term in a teacher reply and choose <b>Save for later</b>. Your highlights stay with this lesson.</p>
              {l.concepts?.map(c => {
                const {start} = c;
                return <article className="concept" key={JSON.stringify(c)}>
                  <h3>{c.term}</h3>
                  {definition(c.term) && <p className="termMeaning">{definition(c.term)}</p>}
                  <p>{c.context.slice(0,start)}<span className="savedTerm">{c.term}</span>{c.context.slice(start+c.term.length)}</p>
                  <div className="actions">
                    <button disabled={busy} onClick={()=>{
                      setPanel(null);
                      setTab("chat");
                      void act(()=>teach("Help me explore “" + c.term + "” one idea at a time. How does it work in this example? " + c.context));
                    }}>Deep dive</button>
                    <button onClick={()=>act(()=>changeConcept(c,true))}>Remove</button>
                  </div>
                </article>;
              })}
            </>}
            {panel === "history" &&
              (dialog ? (
                dialog.length ? (
                  dialog.map((r: any) => (
                    <button
                      className="historyRow"
                      key={r.id}
                      onClick={() =>
                        act(() => openLesson("lessons/" + r.id + "/open"))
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
                    <dt>Codex settings</dt>
                    <dd>{dialog.codexModel} · {dialog.codexEffort} reasoning · {dialog.codexSpeed}</dd>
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
                      {l.metrics.timing && <>
                        <br />Retrieval {l.metrics.timing.retrievalMs} ms · generation {l.metrics.timing.generationMs} ms · validation {l.metrics.timing.validationMs} ms
                        <br />First text {l.metrics.timing.firstTextMs} ms
                        {firstAudioMs != null && <> · First audio {firstAudioMs} ms</>}
                      </>}
                    </p>
                  )}
                </>
              ) : (
                <p>Checking CLI authentication and Unblocked read access…</p>
              ))}
            {panel === "recap" && l && (
              <>
                <div className="recapScroll" key={String(editingRecap)}>
                {!editingRecap ? <div className="recapLayout">
                  <RecapOverview lesson={l}/>
                  <aside className="recapAside">
                  <h3>Open decisions</h3>
                  {l.card.decisions.length ? <ul>{l.card.decisions.map((d,i)=><li key={i}>{d}</li>)}</ul> : <p>No open decisions recorded.</p>}
                  {l.card.suggestion && <button className="outline" onClick={()=>setEditingRecap(true)}>Review suggested additions</button>}
                <details className="practice">
                  <summary>Learning memory · {practice.length} {practice.length===1?"topic":"topics"} · {practice.filter(c=>c.due<=Date.now()).length} due</summary>
                  {companion && <div>
                    <p>Save a snapshot to {companion} with opaque topic IDs, recall counts and review dates. Local edits and forgetting a topic leave the snapshot unchanged until you replace or delete it.</p>
                    {(["save", "delete"] as const).map(action => <button key={action} className="outline"
                      disabled={snapshot?.pending || !!l.active}
                      onClick={async () => {
                        setSnapshot({ lesson: l.id, message: "Updating…", pending: true });
                        try {
                          await request(path("practice/snapshot"), { action });
                          setSnapshot({ lesson: l.id, message: action === "save" ? "Snapshot saved." : "Snapshot deleted.", pending: false });
                        } catch {
                          setSnapshot({ lesson: l.id, message: "Could not update snapshot. Check your service sign-in.", pending: false });
                        }
                      }}>{action === "save" ? "Save snapshot" : "Delete remote snapshot"}</button>)}
                    {snapshot?.lesson === l.id && <p role="status">{snapshot.message}</p>}
                  </div>}
                  <p>Lesson content stays in this local profile. Review dates follow your answers. Forget removes the topic from future practice across this track.</p>
                  {!practice.length && <p>Explain a step in your own words to start building your review list.</p>}
                  {practice.map(c=><article className="concept" key={c.id}>
                    <h3>{c.topic}</h3>
                    <details><summary>What I demonstrated</summary><p>{c.skill}</p></details>
                    <p>Last demonstrated {new Date(c.lastRecall).toLocaleString()} · {c.recalls} successful {c.recalls===1?"recall":"recalls"}</p>
                    {c.result==="missed" && <p>Needs practice since {new Date(c.at).toLocaleString()}</p>}
                    <p>{c.due<=Date.now() ? "Review due" : "Next review"} · {new Date(c.due).toLocaleString()}</p>
                    <small>{c.path}</small>
                    <div className="actions">
                      <button disabled={busy || !!l.investigation || l.state==="error"} onClick={()=>act(async()=>{
                        const version=epoch.current;
                        voice.current?.stopSpeech();
                        await request(path("practice"),{action:"review",id:c.id});
                        if (version===epoch.current) { setPanel(null); setTab("chat"); }
                      })}>Review now</button>
                      <button disabled={busy} onClick={()=>act(async()=>{
                        const version=epoch.current;
                        const items=await request(path("practice"),{action:"forget",id:c.id});
                        if (version===epoch.current) setPractice(items);
                      })}>Forget</button>
                    </div>
                  </article>)}
                </details>
                {!!l.card.checks?.length && <details className="reviewQuestions">
                  <summary>Practice questions · {l.card.checks.length}</summary>
                  <ol>{l.card.checks.map((q,i)=><li key={i}>{q}</li>)}</ol>
                </details>}
                  </aside>
                </div> : <>
                {l.card.suggestion && !proposal && (
                  <details open>
                    <summary>Suggested additions</summary>
                    <p style={{whiteSpace:"pre-wrap"}}>{l.card.suggestion.recap}</p>
                    {l.card.suggestion.decisions.map(d => <p key={d}>{d}</p>)}
                    <div className="actions">
                      <button onClick={() => {
                        const suggestion = l.card.suggestion!;
                        setRecap([recap, suggestion.recap].filter(Boolean).join("\n\n"));
                        setDecisions([...new Set([...decisions.split("\n"), ...suggestion.decisions])].filter(Boolean).join("\n"));
                        setProposal("accept");
                      }}>Add to draft</button>
                      <button onClick={() => setProposal("dismiss")}>Dismiss</button>
                    </div>
                  </details>
                )}
                {proposal && <small>{proposal === "accept" ? "Additions included in draft." : "Suggestions will be dismissed when you save."}</small>}
                {!!l.card.history?.length && <details>
                  <summary>Saved versions</summary>
                  {l.card.history.map(entry => <section key={entry.version}>
                    <b>{new Date(entry.savedAt).toLocaleString()}</b>
                    <p style={{whiteSpace:"pre-wrap"}}>{entry.recap}</p>
                    {entry.decisions.map((d, i) => <p key={i}>{d}</p>)}
                    <button onClick={() => {
                      setRecap(entry.recap);
                      setDecisions(entry.decisions.join("\n"));
                      setRestoreVersion(entry.version);
                      setProposal(null);
                    }}>Restore to draft</button>
                  </section>)}
                </details>}
                <label>
                  Lesson notes
                  <textarea
                    value={recap}
                    onChange={(e) => setRecap(e.target.value)}
                    rows={15}
                  />
                </label>
                <label>
                  Open decisions and owners
                  <textarea
                    rows={6}
                    value={decisions}
                    onChange={(e) => setDecisions(e.target.value)}
                    placeholder="One open decision per line"
                  />
                </label>
                </>}
                </div>
                <div className="actions recapFooter">
                  <button className={editingRecap ? "outline" : "primary"} onClick={()=>setEditingRecap(!editingRecap)}>
                    {editingRecap ? "Overview" : "Edit notes"}
                  </button>
                  {editingRecap && <button
                    className="primary"
                    onClick={() =>
                      act(async () => {
                        const version = panelVersion.current;
                        const c = await request(path("recap"), {
                          recap,
                          version: recapVersion,
                          restoreVersion,
                          acceptSuggestion: proposal === "accept",
                          dismissSuggestion: proposal === "dismiss",
                          decisions: decisions
                            .split("\n")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                        if (version === panelVersion.current) {
                          setRV(c.version);
                          setEditingRecap(false);
                          setProposal(null);
                          setRestoreVersion(undefined);
                        }
                      })
                    }
                  >
                    <Check size={15} />
                    Save edits
                  </button>}
                  <button
                    disabled={
                      !!proposal || !!restoreVersion || recap !== l.card.recap ||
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
    </TeacherProfile.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
