// Opt-in check against the installed checkouts. Reads pinned Git objects only.
import { catalog, applyTrack } from "../server/catalog";
import { foundations } from "../server/foundations";
import { evidence, pin } from "../server/git";
import assert from "node:assert/strict";

let checked = 0;
for (const repo of (await catalog()).repositories) {
  for (const track of repo.tracks) {
    const stages = foundations(repo.id, track.id);
    if (!stages.length) continue;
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
      sources.every((s) => s.kind === "code" && s.revision === target.head),
    );
    console.log(
      track.title,
      target.head.slice(0, 10),
      sources.length,
      "excerpts",
    );
    if (track.id === "order-lifecycle") {
      assert.ok(!sources.some((s) => /pixie|braintree/i.test(s.path)));
      for (const provider of ["Pixie", "Stripe"]) {
        const focused = await evidence(
          target,
          "How does " + provider + " handle webhooks?",
        );
        assert.ok(
          focused.some((s) => s.path.endsWith(provider + "WebhookAdapter.ts")),
          provider,
        );
      }
    }
    checked++;
  }
}
assert.ok(checked, "No supported track checkouts found.");
console.log("Checked", checked, "tracks");
