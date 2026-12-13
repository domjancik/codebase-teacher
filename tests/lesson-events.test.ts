import test from "node:test";
import assert from "node:assert/strict";
import { watchLesson } from "../src/lesson-events";

test("a temporary refresh failure recovers in place while denied access closes the stream", async t => {
  t.mock.timers.enable({apis: ["setTimeout"]});
  let source!: Stream;
  class Stream {
    static OPEN = 1;
    static CLOSED = 2;
    readyState = Stream.OPEN;
    onmessage?: (e: {data: string}) => void;
    constructor() { source = this; }
    emit(type: string) { this.onmessage?.({data: JSON.stringify({type, turnId: "turn"})}); }
    close() { this.readyState = Stream.CLOSED; }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "EventSource");
  Object.defineProperty(globalThis, "EventSource", {value: Stream, configurable: true});
  t.after(() => original ? Object.defineProperty(globalThis, "EventSource", original)
                         : Reflect.deleteProperty(globalThis, "EventSource"));
  const statuses = [503, 200, 403];
  t.mock.method(globalThis, "fetch", async () => {
    const status = statuses.shift();
    return Response.json(status === 200 ? {id: "lesson", seq: 2} : {error: "Unavailable"}, {status});
  });
  const updates: string[] = [];
  const close = watchLesson("lesson", {
    started: id => updates.push(id),
    received: lesson => updates.push(lesson.id),
    reconnecting: pending => updates.push(pending ? "pending" : "connected"),
    unavailable: e => updates.push(e.message),
  });
  t.after(close);
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  source.emit("started");
  await settle();
  assert.deepEqual(updates, ["turn", "pending"]);
  t.mock.timers.tick(500);
  await settle();
  assert.deepEqual(updates, ["turn", "pending", "lesson", "connected"]);
  source.emit("completed");
  await settle();
  assert.equal(source.readyState, Stream.CLOSED);
  assert.equal(updates.at(-1), "Unavailable");
});
