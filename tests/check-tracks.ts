// Opt-in check against the installed checkouts. Reads pinned Git objects only.
import { catalog, applyTrack } from "../server/catalog";
import { foundations } from "../server/foundations";
import { evidence, pin } from "../server/git";
import assert from "node:assert/strict";

let checked = 0;
for (const repo of (await catalog()).repositories) {
  for (const track of repo.tracks) {
    const stages = foundations(repo.id, track.id);

    const target = await pin(
      {
        checkoutPath: repo.checkoutPath,
        headRef: "HEAD",
        pr: null,
        baseRef: null,
      },
      "Explain",
      "Developer",
    );
    await applyTrack(target, { repositoryId: repo.id, trackId: track.id });
    const sources = await evidence(target);
    assert.ok(sources.length, track.title + " has no evidence");
    const missing = stages.flatMap(([path, ...markers]) =>
      markers
        .filter(
          (marker) =>
            !sources.some((s) => s.path === path && s.text.includes(marker)),
        )
        .map((marker) => path + " → " + marker),
    );
    if (missing.length) {
      console.error(track.title, missing);
      process.exitCode = 1;
    }
    assert.ok(
      sources.every((s) => s.revision === target.head),
    );
    console.log(
      track.title,
      target.head.slice(0, 10),
      sources.length,
      "excerpts",
    );
    checked++;
  }
}
if (!checked) console.log("No matching local checkouts. Set TEACHER_CHECKOUT_ROOT or install a pack.");
console.log("Checked", checked, "tracks");
