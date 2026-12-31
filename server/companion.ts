import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { SpeechVoice } from "../shared/speech-voices";

// Configured by the local operator only. Never forward the provider API key.
export function companionOrigin() {
  const url = process.env.TEACHER_SERVICE_ORIGIN;
  if (!url) return;
  if (new URL(url).origin !== url || !url.startsWith("https://") ||
      !process.env.TEACHER_SERVICE_TOKEN_FILE)
    throw Error("Configure an HTTPS service origin and a token file.");
  return url;
}

export function serviceToken() {
  try {
    const token = readFileSync(process.env.TEACHER_SERVICE_TOKEN_FILE!, "utf8").trim();
    if (/^[\w.-]{16,8192}$/.test(token)) return token;
  } catch {}
  throw Error("Refresh the local service credential.");
}

export function narration(input: string, voice: SpeechVoice, signal: AbortSignal) {
  const origin = companionOrigin();
  if (!origin) throw Error("Service unavailable.");
  return fetch(origin + "/v1/narration", {
    method: "POST", redirect: "error", signal,
    headers: { Authorization: "Bearer " + serviceToken(), "Content-Type": "application/json" },
    body: JSON.stringify({ input, voice }),
  });
}

type Review = { id: string; recalls: number; due: number };
export async function shareProgress(lesson: string, cards: Review[] | null) {
  const origin = companionOrigin();
  if (!origin) throw Error("Service unavailable.");
  const opaque = (value: string) => createHash("sha256").update(JSON.stringify([lesson, value])).digest("hex");
  const response = await fetch(origin + "/v1/progress/" + opaque("snapshot"), {
    method: cards ? "PUT" : "DELETE", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Bearer " + serviceToken(), "Content-Type": "application/json" },
    body: cards ? JSON.stringify({ version: 1, topics: cards.map(({ id, recalls, due }) =>
      ({ id: opaque("topic:" + id), recalls, due })) }) : undefined,
  });
  await response.body?.cancel();
  if (response.status !== 204) throw Error("Progress request failed. Check your service sign-in.");
}
