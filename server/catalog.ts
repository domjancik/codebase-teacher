import { realpath } from "node:fs/promises";
import path from "node:path";
import { config, root } from "./config";
import { git, remoteId } from "./git";
import type {
  CatalogRepository,
  LearningTrack,
  LessonTarget,
  TrackSelection,
} from "../shared/types";

function track(
  id: string,
  title: string,
  description: string,
  ...paths: string[]
): LearningTrack {
  return { id, title, description, paths };
}

function guideTrack(
  id: string,
  title: string,
  description: string,
  ...guides: string[]
): LearningTrack {
  return {
    ...track(
      id,
      title,
      description,
      ...guides.map((file) => "docs/guides/" + file + ".md"),
    ),
    source: "pinned-guides",
  };
}

const repositories: {id:string;owner:string;name:string;system:string;tracks:LearningTrack[]}[] = [
  {
    "id": "demo-mono",
    "owner": "sample-org",
    "name": "demo-mono",
    "system": "Demo",
    "tracks": [
      {
        "id": "architecture-fundamentals",
        "title": "Architecture fundamentals",
        "description": "Explore Architecture fundamentals",
        "paths": [
          "docs/guides/architecture-guidelines.md",
          "docs/guides/communication-patterns.md"
        ],
        "source": "pinned-guides"
      },
      {
        "id": "deployment-model",
        "title": "Deployment model",
        "description": "Explore Deployment model",
        "paths": [
          "docs/guides/deployment.md",
          "docs/guides/release-workflows.md"
        ],
        "source": "pinned-guides"
      },
      {
        "id": "billing",
        "title": "Billing routes and storage",
        "description": "Explore Billing routes and storage",
        "paths": [
          "modules/billing/src/routes",
          "modules/billing/src/services",
          "modules/billing/src/db"
        ]
      },
      {
        "id": "order-lifecycle",
        "title": "Order lifecycle",
        "description": "Explore Order lifecycle",
        "paths": [
          "modules/orders/src"
        ]
      }
    ]
  },
  {
    "id": "demo-cd",
    "owner": "sample-org",
    "name": "demo-cd",
    "system": "Demo",
    "tracks": [
      {
        "id": "runtime",
        "title": "Runtime",
        "description": "Follow startup",
        "paths": [
          "src"
        ]
      }
    ]
  },
  {
    "id": "dashboard",
    "owner": "sample-org",
    "name": "dashboard",
    "system": "Demo",
    "tracks": [
      {
        "id": "runtime",
        "title": "Runtime",
        "description": "Follow startup",
        "paths": [
          "src"
        ]
      }
    ]
  }
];

async function matches(checkout: string, repo: (typeof repositories)[number]) {
  const names = (await git(checkout, "remote"))
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const ids = await Promise.all(
    names.map(async (n) =>
      remoteId(await git(checkout, "remote", "get-url", n)),
    ),
  );
  return ids.includes("github.com/" + repo.owner + "/" + repo.id);
}

// Only named catalog checkouts are eligible. A matching Git remote is
// sufficient even if this checkout currently has no selectable tracks.
export async function investigationPeers(
  names: string[],
  primary: LessonTarget,
) {
  const directory =
    process.env.TEACHER_CHECKOUT_ROOT ?? path.resolve(root, "..");
  const found = [];
  for (const repo of repositories) {
    if (
      !names.includes(repo.id) ||
      primary.repo.endsWith("/" + repo.id) ||
      primary.track?.repositoryId === repo.id
    )
      continue;
    try {
      const checkout = await realpath(path.join(directory, repo.id));
      if (checkout !== primary.checkout && (await matches(checkout, repo)))
        found.push({
          checkout,
          repo: "github.com/" + repo.owner + "/" + repo.id,
        });
    } catch {
      /* A missing checkout is reported as a coverage gap. */
    }
  }
  return found;
}

export const investigationNames = repositories.map((r) => r.id);

export async function catalog(
  directory = process.env.TEACHER_CHECKOUT_ROOT ?? path.resolve(root, ".."),
): Promise<{ repositories: CatalogRepository[] }> {
  const available = await Promise.all(
    repositories.map(async (repo) => {
      const candidates = [path.join(directory, repo.id)];
      if (config.target.checkoutPath)
        candidates.unshift(config.target.checkoutPath);
      for (const candidate of candidates) {
        try {
          const checkout = await realpath(candidate);
          if (!(await matches(checkout, repo))) continue;
          const paths = [...new Set(repo.tracks.flatMap((t) => t.paths))];
          const found = new Set(
            (
              await git(
                checkout,
                "ls-tree",
                "-z",
                "--name-only",
                "HEAD",
                "--",
                ...paths,
              )
            ).split("\0"),
          );
          const tracks = repo.tracks.filter((t) =>
            t.source === "pinned-guides"
              ? found.has(t.paths[0])
              : t.paths.some((p) => found.has(p)),
          );
          if (tracks.length)
            return {
              id: repo.id,
              name: repo.name,
              system: repo.system,
              checkoutPath: checkout,
              tracks,
            };
        } catch {
          /* Unavailable checkouts stay accessible through the custom target form. */
        }
      }
      return null;
    }),
  );
  return {
    repositories: available.filter((r): r is CatalogRepository => r !== null),
  };
}

export async function applyTrack(
  target: LessonTarget,
  selection: TrackSelection,
) {
  const repo = repositories.find((r) => r.id === selection.repositoryId);
  const chosen = repo?.tracks.find((t) => t.id === selection.trackId);
  if (!repo || !chosen) throw Error("Unknown repository or learning track.");
  if (!(await matches(target.checkout, repo)))
    throw Error(
      "This learning track belongs to the " + repo.name + " repository.",
    );
  target.track = {
    repositoryId: repo.id,
    trackId: chosen.id,
    title: chosen.title,
    description: chosen.description,
    paths: chosen.paths,
    ...(chosen.source && { source: chosen.source }),
  };
}
