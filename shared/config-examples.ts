import type { BoardScene, Lesson } from "./types";

export type ConfigExample = {
  path: string;
  revision: string;
  environment: string;
  service: string;
  section: "image" | "hpa";
  start: number;
  lines: string[];
  stepIds: string[];
  highlight: number;
};

export function configKeys(text: string) {
  const hpa = text.match(
    /\b(maxReplicas|minReplicas|targetCPUUtilizationPercentage|targetMemoryUtilizationPercentage)\b/i,
  )?.[0];
  return {
    hpa:
      hpa ??
      (/\b(hpa|autoscal\w*|replica (?:limit|cap|count))\b/i.test(text)
        ? "enabled"
        : ""),
    image:
      /\b(image[. ]tags?|tagged image|image\.tag|values\.ya?ml.{0,60}tag|(?:dev|PR|build|release) tags?)\b/i.test(
        text,
      )
        ? "tag"
        : "",
  };
}

export function configScene(l: Lesson, scene?: BoardScene) {
  return (
    !!scene &&
    scene.revision === l.target.head &&
    l.target.mode === "Explain" &&
    [
      "github.com/sample-org/demo-mono",
      "github.com/sample-org/demo-cd",
    ].includes(l.target.repo) &&
    scene.steps.some((s) => {
      const keys = configKeys(s.label);
      return keys.hpa || keys.image;
    })
  );
}
