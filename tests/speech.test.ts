import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";
import type { Element, Root } from "hast";
import { highlightSpeech, speechCues } from "../shared/speech";

test("the highlighted text matches the spoken sentence across Markdown boundaries", () => {
  const markdown = "**Start** with `deploy.yml`. Then read [the guide](https://example.com).\n\n- A queue\n- A worker";
  const cues = speechCues(markdown);
  assert.deepEqual(cues, ["Start with deploy.yml.", "Then read the guide.", "A queue", "A worker"]);
  for (const [index, cue] of cues.entries()) {
    const tree = toHast(fromMarkdown(markdown)) as Root;
    highlightSpeech(index)(tree);
    const parts: string[] = [];
    function read(parent: Root | Element, marked = false) {
      for (const child of parent.children) {
        if (child.type === "element") read(child, marked || child.tagName === "mark");
        if (marked && child.type === "text") parts.push(child.value);
      }
    }
    read(tree);
    assert.equal(parts.join(""), cue);
  }
});

test("saved terms span Markdown leaves and stay inside the narrated sentence", () => {
  const text = "Listen. Use **Argo** `Events` here.";
  const tree = toHast(fromMarkdown(text)) as Root;
  highlightSpeech(1,true,[{messageId:"one",cue:1,start:4,term:"Argo Events",context:"Use Argo Events here."}])(tree);
  let saved = "";
  function read(parent:Root | Element, speaking=false) {
    for (const node of parent.children) {
      if (node.type !== "element") continue;
      if (String(node.properties.className) === "savedTerm") {
        assert.ok(speaking);
        for (const child of node.children) if (child.type === "text") saved += child.value;
      }
      read(node,speaking || node.tagName === "mark");
    }
  }
  read(tree);
  assert.equal(saved,"Argo Events");
});
