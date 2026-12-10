import WebSocket from "ws";
import { randomUUID } from "node:crypto";
import { load, asset, cachedBytes } from "./store";
import { authorize, events } from "./lesson";
import type { Lesson } from "../shared/types";
import { hash } from "./git";
const pending = new Map<string, string>();
const sockets = new Map<
  string,
  { socket: WebSocket; token: string; close: () => void }
>();
function key() {
  if (!process.env.OPENAI_API_KEY)
    throw Error("Set OPENAI_API_KEY in .env to enable voice.");
  return process.env.OPENAI_API_KEY;
}
export function closeVoice(id: string, token?: string) {
  if (!token || pending.get(id) === token) pending.delete(id);
  const current = sockets.get(id);
  if (current && (!token || current.token === token)) current.close();
}
export async function connect(l: Lesson, sdp: string, token: string) {
  const headers = {
    Authorization: "Bearer " + key(),
    "Content-Type": "application/json",
  };
  closeVoice(l.id);
  pending.set(l.id, token);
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
  const listener = (event: { type: string; turnId: string }) => {
    if (event.type !== "completed" || !delegation) return;
    const state = load(l.id),
      approved = state.messages.find(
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
    if (sockets.get(l.id)?.socket === socket) sockets.delete(l.id);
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
  if (pending.get(l.id) !== token) {
    socket.once("open", close);
    throw Error("Voice connection cancelled.");
  }
  sockets.set(l.id, { socket, close, token });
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
  if (pending.get(l.id) !== token) {
    close();
    throw Error("Voice connection cancelled.");
  }
  return { sdp: result.transport.sdp };
}
export async function clip(l: Lesson, messageId: string) {
  await authorize(l, true);
  const m = l.messages.find((m) => m.id === messageId && m.role === "teacher");
  if (!m || l.state === "error") throw Error("Approved speech unavailable.");
  const k = hash(
    JSON.stringify([
      "speech/v1",
      "gpt-4o-mini-tts",
      "coral",
      l.target.checkout,
      m.text,
      l.evidence
        .filter((e) => m.evidence.includes(e.id))
        .map((e) => [e.digest, e.scope]),
    ]),
  );
  const prior = cachedBytes(k);
  if (prior) return prior;
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key(),
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(40000),
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      voice: "coral",
      input: m.text,
      response_format: "mp3",
    }),
  });
  if (!r.ok)
    throw Error("Speech rendering unavailable (HTTP " + r.status + ").");
  const bytes = Buffer.from(await r.arrayBuffer());
  return asset(
    k,
    {
      revision: l.target.head,
      base: l.target.base,
      message: m.id,
      renderer: "speech/v1",
      sources: m.evidence,
    },
    () => bytes,
  ).bytes;
}
