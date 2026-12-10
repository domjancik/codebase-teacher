import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";
import type { Element, Root, Text } from "hast";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
const blocks = new Set(["p", "li", "ul", "ol", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "br", "hr"]);

// Use the same rendered text for synthesis and highlighting. A sentence can
// cross links, emphasis and inline code while retaining their markup.
function indexSpeech(tree: Root, active?: number) {
  const cues: string[] = [];
  let leaves: { parent: Root | Element; node: Text; offset: number }[] = [];
  let text = "";
  function flush() {
    for (const { segment, index } of sentences.segment(text)) {
      const spoken = segment.trim();
      if (!spoken) continue;
      if (cues.length === active) {
        const start = index + segment.indexOf(spoken);
        const end = start + spoken.length;
        for (const { parent, node, offset } of leaves) {
          const a = Math.max(0, start - offset);
          const b = Math.min(node.value.length, end - offset);
          if (a >= b) continue;
          const at = parent.children.indexOf(node);
          parent.children.splice(at, 1,
            { type: "text", value: node.value.slice(0, a) },
            { type: "element", tagName: "mark", properties: { className: ["spokenCue"] },
              children: [{ type: "text", value: node.value.slice(a, b) }] },
            { type: "text", value: node.value.slice(b) });
        }
      }
      cues.push(spoken);
    }
    leaves = [];
    text = "";
  }
  function visit(parent: Root | Element) {
    for (const child of [...parent.children]) {
      if (child.type === "element" && child.tagName !== "img") {
        const block = blocks.has(child.tagName);
        if (block) flush();
        visit(child);
        if (block) flush();
      } else {
        let leaf: Text;
        if (child.type === "text") leaf = child;
        else if (child.type === "raw" || (child.type === "element" && child.tagName === "img")) {
          leaf = { type: "text", value: child.type === "raw" ? child.value : String(child.properties.alt ?? "") };
          parent.children.splice(parent.children.indexOf(child), 1, leaf);
        } else continue;
        leaves.push({ parent, node: leaf, offset: text.length });
        text += leaf.value;
      }
    }
  }
  visit(tree);
  flush();
  return cues;
}

export function speechCues(markdown: string) {
  const tree = toHast(fromMarkdown(markdown), { allowDangerousHtml: true });
  return tree.type === "root" ? indexSpeech(tree) : [];
}

export function highlightSpeech(index: number) {
  return (tree: Root) => { indexSpeech(tree, index); };
}
