import { createContext, useContext, memo, useEffect, useRef, useState, type RefObject } from "react";
import { Avatar, type Mood } from "./Avatar";
import type { TeacherScene, TeacherState } from "./teacher3d";
import { defaultTeacher } from "./teacher-preferences";
import "./teacher.css";

export const TeacherProfile = createContext(defaultTeacher);
export type { TeacherState };

export const stateLabel: Record<TeacherState, string> = {
  standby: "Standby",
  greeting: "Hello",
  ready: "Ready",
  attentive: "Reading along",
  searching: "Looking through sources",
  thinking: "Preparing the answer",
  speaking: "Speaking",
  listening: "Listening",
  pointing: "On the board",
  happy: "That matches the source",
  concerned: "Check this against the source",
  error: "The turn failed",
};

const fallbackMood: Partial<Record<TeacherState, Mood>> = {
  standby: "standby",
  searching: "reading",
  thinking: "reading",
  speaking: "speaking",
  listening: "listening",
};

// Forward appearance and pose changes to the same scene so live audio and
// movement stay in sync. The SVG avatar takes over if WebGL is unavailable.
export const Teacher = memo(function Teacher({
  state,
  level,
  mouthOpening,
}: {
  state: TeacherState;
  level?: RefObject<number>;
  mouthOpening?: () => number;
}) {
  const profile = useContext(TeacherProfile);
  const appearance = useRef(profile);
  appearance.current = profile;
  const figure = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    scene = useRef<TeacherScene | null>(null),
    latest = useRef(state),
    [flat, setFlat] = useState(false);
  latest.current = state;
  useEffect(() => {
    let dead = false,
      sizes: ResizeObserver | undefined;
    void import("./teacher3d")
      .then(({ TeacherScene }) => {
        const el = canvas.current;
        if (dead || !el) return;
        const made = new TeacherScene(
          el,
          window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        );
        made.level = () => level?.current ?? 0;
        if (mouthOpening) made.mouthOpening = mouthOpening;
        made.setAppearance(appearance.current);
        made.setState(latest.current);
        scene.current = made;
        sizes = new ResizeObserver(() => made.resize());
        sizes.observe(el);
      })
      .catch(() => {
        if (!dead) setFlat(true);
      });
    return () => {
      dead = true;
      sizes?.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    scene.current?.setAppearance(profile);
  }, [profile]);
  useEffect(() => {
    scene.current?.setState(state);
  }, [state]);
  useEffect(() => {
    const el = figure.current;
    if (!flat || !el || !mouthOpening || state !== "speaking" ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame: number;
    const draw = () => {
      el.style.setProperty("--mouth-open", String(mouthOpening()));
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      el.style.removeProperty("--mouth-open");
    };
  }, [flat, state, mouthOpening]);
  return (
    <div ref={figure} className="teacherFigure" data-state={state} aria-hidden="true">
      {flat ? (
        <Avatar profile={profile} mood={fallbackMood[state] ?? "ready"} />
      ) : (
        <canvas ref={canvas} />
      )}
    </div>
  );
});
