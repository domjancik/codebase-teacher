import {
  ArrowDown,
  ArrowRight,
  Database,
  Radio,
  Boxes,
  Server,
  GitBranch,
} from "lucide-react";
import type { BoardScene } from "../shared/types";
import "./flow.css";

export function Flow({
  scene,
  active,
  pointer,
  select,
}: {
  scene: BoardScene;
  active?: string;
  pointer?: string;
  select: (id: string) => void;
}) {
  const flow = scene.flow!;
  return (
    <div className="flowFrame">
      <ol className="flowRoute" aria-label="Ownership and communication">
        {flow.map((stop, i) => {
          const step = scene.steps[stop.claim];
          const Icon =
            stop.via === "event" || stop.via === "queue"
              ? Radio
              : stop.via === "read" || stop.via === "write"
                ? Database
                : stop.via === "decision"
                  ? GitBranch
                  : stop.via === "HTTP"
                    ? Server
                    : Boxes;
          return (
            <li key={i}>
              <button
                className="flowStop"
                aria-pressed={step.id === (pointer || active)}
                data-teacher-pointer={
                  step.id === pointer ? "handoff" : undefined
                }
                onClick={() => select(step.id)}
              >
                <span className="flowLink" data-type={stop.via}>
                  {i > 0 && (
                    <>
                      <ArrowRight className="across" size={18} />
                      <ArrowDown className="down" size={18} />
                    </>
                  )}
                  <b>{i ? stop.via : "Start"}</b>
                </span>
                <span className="flowBoundary">
                  <span className="flowOwner">
                    <Icon size={16} />
                    {stop.owner}
                  </span>
                  <strong>{stop.name}</strong>
                  <span>{stop.action}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
