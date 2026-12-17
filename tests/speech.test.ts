import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";
import type { Element, Root } from "hast";
import { captionSpeech, highlightSpeech, speechCues } from "../shared/speech";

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

test("quick explanations preserve sentence offsets across Markdown and saved highlights", async () => {
  const { glossaryTerms, definition } = await import("../src/glossary");
  const text = "Use **Argo** Events with RabbitMQ.";
  const tree = toHast(fromMarkdown(text)) as Root;
  const context = speechCues(text)[0];
  highlightSpeech(0,true,[{messageId:"one",cue:0,start:4,term:"Argo Events",context}],glossaryTerms)(tree);
  const starts: unknown[] = [];
  function read(parent:Root | Element) {
    for (const node of parent.children) {
      if (node.type !== "element") continue;
      if (node.properties.dataTerm === "Argo Events") starts.push(node.properties.dataStart);
      read(node);
    }
  }
  read(tree);
  assert.deepEqual(starts,[4,4]);
  assert.equal(definition("Argo CD"),definition("ArgoCD"));
  assert.match(definition("Argo Events")!,/trigger/);
  assert.deepEqual(glossaryTerms("RabbitMqEventPublisher /HTTP api"),[]);
});

test("repository links preserve spoken text and respect existing links and code blocks", async () => {
  const { linkRepositories, repositoryParts, setRepositoryLinks } = await import("../src/RepositoryLinks");
  setRepositoryLinks({"demo-cd":"sample-org","demo-mono":"sample-org","demo-infra":"sample-org","demo-db":"sample-team"});
  const md = "From **demo-mono** to `demo-cd` and demo-infra. [demo-cd](https://example.org)\n\n    demo-mono";
  const tree = toHast(fromMarkdown(md)) as Root;
  linkRepositories()(tree);
  highlightSpeech(0, true, [])(tree);
  const urls: string[] = [];
  let spoken = "";
  function read(parent: Root | Element, active=false) {
    for (const node of parent.children) {
      if (node.type === "text" && active) spoken += node.value;
      if (node.type !== "element") continue;
      if (node.tagName === "a") urls.push(String(node.properties.href));
      read(node, active || node.tagName === "mark");
    }
  }
  read(tree);
  assert.equal(spoken, speechCues(md)[0]);
  assert.deepEqual(urls, [
    "https://github.com/sample-org/demo-mono",
    "https://github.com/sample-org/demo-cd",
    "https://github.com/sample-org/demo-infra",
    "https://example.org",
  ]);
  const text = "demo-cd-dev demo-mono/config.yml other/demo-cd demo-db.sql sample-team/demo-cd";
  assert.deepEqual(repositoryParts(text), [{text}]);
  assert.equal(repositoryParts("Sample-team/demo-db")[0].href, "https://github.com/sample-team/demo-db");
});

test("bubble isolates a cue by position and keeps inline formatting without a live highlight", () => {
  const tree = toHast(fromMarkdown("What runs next? **What runs** `next`? Then stop.")) as Root;
  captionSpeech(1)(tree);
  const tags: string[] = [];
  function read(parent: Root | Element): string {
    return parent.children.map(node => {
      if (node.type === "text") return node.value;
      if (node.type !== "element") return "";
      tags.push(node.tagName);
      return read(node);
    }).join("");
  }
  assert.equal(read(tree), "What runs next?");
  assert.ok(tags.includes("strong") && tags.includes("code") && !tags.includes("mark"));
});
