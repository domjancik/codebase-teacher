import type { Lesson } from "../shared/types";
import { HttpError, request } from "./api";

type LessonEvent = { type: string; turnId: string | null; seq: number };
type Callbacks = {
  started: (turnId: string) => void;
  received: (lesson: Lesson, event: LessonEvent) => void;
  reconnecting: (pending: boolean) => void;
  unavailable: (error: Error) => void;
};

// Only snapshot GETs are retried. Replaying a command could submit a second turn.
export function watchLesson(id: string, callbacks: Callbacks) {
  let source: EventSource;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoff = 500;
  let disposed = false;
  let reading = false;
  let pending: LessonEvent | undefined;
  const path = "lessons/" + id;
  function close() {
    disposed = true;
    source.close();
    clearTimeout(timer);
  }
  function reconnect() {
    if (disposed || timer) return;
    callbacks.reconnecting(true);
    timer = setTimeout(() => {
      timer = undefined;
      void refresh();
    }, backoff);
    backoff = Math.min(backoff * 2, 8000);
  }
  async function refresh() {
    if (disposed || reading) return;
    reading = true;
    const event = pending;
    pending = undefined;
    try {
      const lesson = await request<Lesson>(path);
      if (disposed) return;
      callbacks.received(
        lesson,
        event ?? { type: "snapshot", turnId: lesson.active, seq: lesson.seq },
      );
      if (source.readyState === EventSource.CLOSED) connect();
      if (source.readyState === EventSource.OPEN) {
        clearTimeout(timer);
        timer = undefined;
        backoff = 500;
        callbacks.reconnecting(false);
      } else reconnect();
    } catch (error) {
      if (disposed) return;
      // Access failures and invalid lesson IDs must hide the old lesson.
      if (error instanceof HttpError && !error.retryable) {
        close();
        callbacks.unavailable(error);
        return;
      }
      pending ??= event;
      reconnect();
    } finally {
      reading = false;
      if (pending && !timer) void refresh();
    }
  }
  function connect() {
    source = new EventSource("/api/" + path + "/events");
    source.onerror = reconnect;
    source.onmessage = ({ data }) => {
      if (disposed) return;
      const event: LessonEvent = JSON.parse(data);
      if (event.type === "started" && event.turnId)
        callbacks.started(event.turnId);
      pending = event;
      clearTimeout(timer);
      timer = undefined;
      void refresh();
    };
  }
  connect();
  return close;
}
