import { companionOrigin, narration, serviceToken } from "./companion";
import { scoped } from "./local-runtime";
import { defaultVoice, type SpeechVoice } from "../shared/speech-voices";
import { decideAcknowledgment } from "./acknowledgment";
import WebSocket from "ws";
import { speechCues } from "../shared/speech";
import { randomUUID } from "node:crypto";
import { load, asset, cachedBytes } from "./store";
import { authorize, events, publicState } from "./lesson";
import type { Lesson } from "../shared/types";
import { hash } from "./git";
const pending = scoped(() => new Map<string, string>());
// Narration stays authorized while the live microphone transport reconnects.
const playback = scoped(() => new Map<string, {token:string; approvedPlayback?:string}>());
const sockets = scoped(() => new Map<
  string,
  { socket: WebSocket; token: string; close: () => void }
>());
function key() {
  if (!process.env.OPENAI_API_KEY)
    throw Error("Set OPENAI_API_KEY in .env to enable voice.");
  return process.env.OPENAI_API_KEY;
}
export async function voiceAcknowledgment(l: Lesson, turn: string, token: string, signal: AbortSignal) {
  if (playback().get(l.id)?.token !== token || l.active !== turn || !l.pendingTurn) return;
  const { action, text } = l.pendingTurn;
  if (action === "investigate") return "lookup";
  if (action === "research") return "research";
  if (action === "skip") return "advance";
  if (action === "hint") return "unsure";
  if (!text) return "quiet";
  const previous = l.messages.slice().reverse().find(m =>
    m.role === "teacher" && !m.superseded && !m.failure);
  const prompt = previous?.text.trim().split(/\n\s*\n/).at(-1) ?? "";
  return decideAcknowledgment(prompt, text, AbortSignal.any([signal, AbortSignal.timeout(650)]));
}

export function closeVoice(id: string, token?: string) {
  if (!token || playback().get(id)?.token === token) playback().delete(id);
  if (!token || pending().get(id) === token) pending().delete(id);
  const current = sockets().get(id);
  if (current && (!token || current.token === token)) current.close();
}
export function connectPlayback(id: string, token: string) {
  if (companionOrigin()) serviceToken(); else key();
  closeVoice(id);
  playback().set(id, {token});
  return { listenOnly: true };
}
export function hasLiveControl(id: string, token: string) {
  const session = sockets().get(id);
  return session?.token === token && session.socket.readyState === WebSocket.OPEN;
}
export function recoverPlayback(id:string, token:string) {
  if (companionOrigin()) serviceToken(); else key();
  const owner=playback().get(id)?.token ?? pending().get(id);
  if (owner && owner!==token) return {replaced:true};
  if (!owner) playback().set(id,{token});
  return {live:hasLiveControl(id,token)};
}

export async function connect(l: Lesson, sdp: string, token: string, recovering=false) {
  if (recovering && playback().get(l.id)?.token !== token)
    throw Error("Voice session changed.");
  const headers = {
    Authorization: "Bearer " + key(),
    "Content-Type": "application/json",
  };
  closeVoice(l.id);
  if (recovering) playback().set(l.id,{token});
  pending().set(l.id, token);
  const r = await fetch("https://api.openai.com/v1/live/sessions", {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      session: {
        model: "gpt-live-1.1",
        delegation: { type: "client" },
        wake_policy: { type: "speech" },
        idle_timeout_s: 15,
        instructions:
          "Listen and transcribe. Delegate teaching to the application. Request client delegation when the learner finishes their thought. Allow pauses while they think. The application plays approved speech.",
      },
      transport: { type: "webrtc", sdp },
    }),
  });
  if (!r.ok)
    throw Error(
      "GPT-Live session unavailable (HTTP " +
        r.status +
        "). Text is available.",
    );
  const result = await r.json(),
    sid = result.session?.id;
  if (typeof sid !== "string" || typeof result.transport?.sdp !== "string")
    throw Error("Invalid voice session response.");
  const socket = new WebSocket(
    "wss://api.openai.com/v1/live/sessions/" +
      encodeURIComponent(sid) +
      "/attach",
    {
      headers: { Authorization: headers.Authorization },
      handshakeTimeout: 20000,
    },
  );
  let delegation: string | null = null;
  const seen = new Set<string>();
  const send = (data: object) => {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ ...data, event_id: randomUUID() }));
  };
  const listener = (event: { type: string; turnId: string | null }) => {
    if (event.type !== "completed" || !delegation) return;
    const state = load(l.id),
      approved = publicState(state).messages.find(
        (m) => m.role === "teacher" && m.id === event.turnId,
      );
    if (approved)
      send({
        type: "session.thinking.append",
        delegation_id: delegation,
        content: JSON.stringify({
          reply: approved.text,
          scene: state.view?.scene ?? state.board[0]?.id,
          step: state.view?.step ?? state.board[0]?.steps[0]?.id,
        }),
      });
    delegation = null;
  };
  events.on(l.id, listener);
  const cleanup = () => {
    events.off(l.id, listener);
    if (sockets().get(l.id)?.socket === socket) sockets().delete(l.id);
  };
  socket.on("message", (raw) => {
    try {
      const e = JSON.parse(raw.toString());
      if (e.event_id && seen.has(e.event_id)) return;
      if (e.event_id) seen.add(e.event_id);
      if (
        e.type === "session.delegation.created" &&
        e.delegation.target === "client"
      ) {
        delegation = e.delegation.id;
        send({
          type: "session.thinking.append",
          delegation_id: delegation,
          content: "",
        });
      }
      if (e.type === "session.closed") socket.close();
    } catch {}
  });
  socket.on("error", cleanup);
  socket.on("close", cleanup);
  const close = () => {
    cleanup();
    send({ type: "session.close" });
    setTimeout(() => socket.terminate(), 1200).unref();
  };
  if (pending().get(l.id) !== token) {
    socket.once("open", close);
    throw Error("Voice connection cancelled.");
  }
  sockets().set(l.id, { socket, close, token });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", () =>
        reject(Error("Voice control connection unavailable.")),
      );
      socket.once("close", () =>
        reject(Error("Voice control connection closed.")),
      );
    });
  } catch (e) {
    close();
    throw e;
  }
  if (pending().get(l.id) !== token) {
    close();
    throw Error("Voice connection cancelled.");
  }
  playback().set(l.id,{token});
  pending().delete(l.id);
  return { sdp: result.transport.sdp };
}
export async function speechAudio(l: Lesson, messageId: string, signal: AbortSignal, cue?: number, token?: string, voice: SpeechVoice = defaultVoice) {
  const connection = playback().get(l.id);
  if (cue !== undefined && (!connection || connection.token !== token))
    throw Error("Reconnect voice to play this reply.");
  // The router checks freshness on every request. Force revalidation at the
  // start of each playback, as for the whole-message speech endpoint.
  if (cue === undefined || cue === 0 || connection?.approvedPlayback !== messageId) {
    await authorize(l, true, signal);
    if (connection && cue !== undefined) connection.approvedPlayback = messageId;
  }
  signal.throwIfAborted();
  const live = cue !== undefined && l.active === messageId ? publicState(load(l.id)) : undefined;
  const m = live?.partial?.id === messageId ? live.partial :
    (live?.messages ?? publicState(l).messages).find(m => m.id === messageId && m.role === "teacher" && !m.superseded && !m.failure);
  if (!m || l.state === "error") throw Error("Approved speech unavailable.");
  const input = cue === undefined ? m.text : speechCues(m.text)[cue];
  if (!input) throw Error("Unknown speech segment.");
  const report = l.investigation?.reports.find(r=>r.id===messageId);
  const sources = (report?.sources ?? live?.evidence ?? l.evidence).filter(e => m.evidence.includes(e.id)).map(e => [e.digest, e.scope]);
  const metadata = {
    revision: l.target.head, base: l.target.base, message: messageId, cue,
    renderer: "speech/v1", voice, sources: m.evidence,
  };
  const render = (part: string) => {
    const cacheKey = hash(JSON.stringify([
      cue === undefined ? "speech/v1" : "speech/cue-v1",
      "gpt-4o-mini-tts", voice, l.target.checkout, part, sources,
    ]));
    return renderSpeechPart(part, signal, cacheKey, metadata, voice);
  };
  const parts = speechParts(input);
  // Open the first stream before the router sends its audio headers.
  const first = await render(parts[0]);
  if (parts.length === 1) return first;
  return (async function* () {
    yield* first;
    for (const part of parts.slice(1)) {
      signal.throwIfAborted();
      yield* await render(part);
    }
  })();
}

// Keep individual synthesis requests small, including a single long sentence or code block.
function speechParts(text: string) {
  const maxChars = 4000;
  const parts: string[] = [];
  let start = 0;
  while (text.length - start > maxChars) {
    let end = start + maxChars;
    while (end > start && !/\s/u.test(text[end - 1])) end--;
    if (end === start) {
      end = start + maxChars;
      if (/[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
    }
    const part = text.slice(start, end);
    if (part.trim()) parts.push(part);
    start = end;
  }
  const rest = text.slice(start);
  if (rest.trim()) parts.push(rest);
  if (!parts.length) throw Error("Empty speech segment.");
  return parts;
}

// A preview never accepts learner text or needs access to a lesson.
export function previewSpeech(voice: SpeechVoice, signal: AbortSignal) {
  const input = "Let's trace one request together. Where do you think it goes next?";
  const metadata = { renderer: "voice-preview/v1", model: "gpt-4o-mini-tts", voice, input };
  return renderSpeechPart(input, signal, hash(JSON.stringify(metadata)), metadata, voice);
}

async function renderSpeechPart(input: string, signal: AbortSignal, k: string, metadata: object, voice: SpeechVoice) {
  const cached = cachedBytes(k);
  if (cached) return [cached];
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(40000)]);
  const r = companionOrigin() ? await narration(input, voice, timeout) : await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: "Bearer " + key(), "Content-Type": "application/json" },
    signal: timeout,
    body: JSON.stringify({model: "gpt-4o-mini-tts", voice, input, response_format: "mp3"}),
  });
  if (!r.ok || !r.body) throw Error("Speech rendering unavailable (HTTP " + r.status + ").");
  const reader = r.body.getReader();
  async function* stream() {
    const chunks: Buffer[] = [];
    try {
      for (;;) {
        const result = await reader.read();
        if (result.done) break;
        const chunk = Buffer.from(result.value);
        chunks.push(chunk);
        yield chunk;
      }
      if (!signal.aborted && chunks.length) asset(k, metadata, () => Buffer.concat(chunks));
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  return stream();
}
