# Knowledge packs

The application works with a custom Git checkout and no pack. A pack adds curated lessons and connections between local GitHub checkouts. Keep its JSON and history in a separate private Git repository. It contains file paths, excerpts and organizational knowledge. Never put authentication tokens or learner history in the pack.

## Create and install

Run these commands from the application root after `npm ci`.

```sh
git init ../my-lessons
npm run pack:tool -- init ../my-lessons/pack.json
npm run --silent pack:tool -- schema > ../my-lessons/pack.schema.json
```

Replace the example owner and repository ID with a real GitHub organization and repository, in lowercase. Set the track paths relative to the checkout. See [the synthetic example](tests/example-pack.json) for an optional guided introduction and cross-repository configuration.

```sh
npm run pack:tool -- check ../my-lessons/pack.json
npm run pack:tool -- install ../my-lessons/pack.json
npm run test:tracks
npm run dev
```

Install validates the complete file, then replaces the ignored `teacher.pack.local.json` snapshot atomically. Restart the server after an install. The original pack stays in its own repository. Reinstall an earlier Git revision to roll back. The server loads the installed file as the default. Set `TEACHER_PACK` to override that file. Add packs with unique IDs through a JSON array of file paths in `TEACHER_PACKS`. Set both variables to empty strings for a custom checkout only.

```sh
TEACHER_PACKS='["../extra-lessons/pack.json"]' npm run dev
```

Choose a **Cartridge** in setup to switch collections. Setup links remember the pack ID. Lessons retain the pack ID and release. Keep the same default pack across upgrades to preserve legacy practice keys. Additional tracked courses include their pack ID in practice history.

Place clones under `TEACHER_CHECKOUT_ROOT/<repository id>`. The root defaults to the parent of the app. The catalog checks Git remotes and lists tracks whose paths exist at HEAD. A guide track requires its first path. Repositories with empty track lists can participate in investigations. The app never clones a repository from a pack. Install only packs you trust. Related repositories may supply evidence to the configured teaching provider.

## Data contract

[The validator](server/pack-schema.ts) defines the JSON format. The generated JSON Schema supports editor validation. Run `check` for cross-reference, duplicate ID and path checks as well. The format accepts data only. Unknown fields fail validation.

- `schemaVersion` is the integer format version. `id` identifies the pack. `version` identifies a curriculum release in major.minor.patch form. Increment it for every content change. Keep repository and track IDs stable across releases. Use a new track ID when the learning objective changes substantially.
- `repositories[]` defines `id`, GitHub `owner`, display `name`, `system` and ordered `tracks`. The first available repository and track are the defaults. IDs use lowercase ASCII letters, digits, underscores and hyphens. The app reserves `pull-request` for PR lessons.
- Each track requires an `id`, `title`, `description` and literal Git `paths`. Optional `topics` define the Explain checklist. `summary` supplies the completion text. Use `stages` with a path and exact source anchors to guide retrieval. Lesson claims still require pinned evidence.
- Set `source` to `pinned-guides` for documentation. Optional `sections` select headings. An `intro` binds quoted passages to the first scene, the next scene and an optional slower variant. Each flow stop references a zero-based claim. If the quotes change, the teacher uses its ordinary grounded response.
- `links` maps additional repository names to GitHub owners. `relations` associates keywords with groups of catalog repositories for investigation. `releasePaths` and `releaseHints` prioritize relevant deployment files and lines.
- Optional `deployment` enables the Helm examples integration for `sources`. It looks in the configured `repository` under `regions/<region>/<dev|stage|prod>/services/<service>/values.yaml` and displays selected image and autoscaling fields.

## Track source policy

A track’s `paths` scope the initial lesson. Add this optional `sources` object to the track to specify the full list of repository paths available for investigation. Use repository IDs declared in the same pack and literal checkout-relative paths.

```json
{
  "schemaVersion": 1,
  "investigate": [
    { "repository": "store", "paths": ["src/orders", "docs/orders.md"] },
    { "repository": "delivery", "paths": ["config/test"] }
  ]
}
```

Include guide paths in this list to compare them with implementation. Name a peer in the question or configure a relation to trigger its lookup. An empty list disables investigation. The policy applies to fresh Git searches and reused excerpts. With an explicit policy the app skips external context and automatic deployment examples. Verified findings can return to the main lesson. Earlier conversation remains available to the investigator.

Standalone tracks that omit the policy keep their existing discovery behavior. Managed profiles default to the track paths in the primary repository. The server checks the learner’s grants separately. Policies scope lesson retrieval. They cannot grant access or replace a repository permission check.

## Upgrades

Version 1 uses `topics`. The version 0 seed format used `outline` on each track. Loading a v0 seed upgrades it in memory. To write a new validated file, run the following command.

```sh
npm run pack:tool -- migrate ../my-lessons/pack.json ../my-lessons/v1.json
```

Migration refuses to overwrite a destination. Compare the files, commit the new version in the private repository, and install it. Missing or unknown format versions stop loading. Future schema changes should add a version-specific parser, a deterministic conversion and tests for round trips and rejected data.

Lessons retain their pinned revision, track scope, checklist, summary and pack identity. Existing lessons from before packs receive the matching curriculum on load when the remote and track match. The next normal save persists it. A different pack release skips version-specific stages and scripted introductions for saved lessons. Start a new lesson for updated content. Pack-specific searches require the matching installed release. A saved track retains its source policy. Keep separate learner databases with `TEACHER_DATA_DIR` when switching organizations.
