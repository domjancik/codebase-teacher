import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";
import type { Element, Root, Text } from "hast";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
const blocks = new Set(["p", "li", "ul", "ol", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "br", "hr"]);

// Use the same rendered text for synthesis and highlighting. A sentence can
// cross links, emphasis and inline code while retaining their markup.
function indexSpeech(tree: Root, active?: number, seekable = false) {
  const cues: string[] = [];
  let leaves: { parent: Root | Element; node: Text; offset: number }[] = [];
  let text = "";
  function flush() {
    // Split each text node once even if it contains several playable sentences.
    const ranges = new Map<Text, {start: number; end: number; index: number; focus: boolean}[]>();
    for (const { segment, index } of sentences.segment(text)) {
      const spoken = segment.trim();
      if (!spoken) continue;
      if (seekable || cues.length === active) {
        const start = index + segment.indexOf(spoken);
        const end = start + spoken.length;
        let focus = true;
        for (const { node, offset } of leaves) {
          const a = Math.max(0, start - offset);
          const b = Math.min(node.value.length, end - offset);
          if (a >= b) continue;
          const pieces = ranges.get(node) ?? [];
          pieces.push({start: a, end: b, index: cues.length, focus});
          ranges.set(node, pieces);
          focus = false;
        }
      }
      cues.push(spoken);
    }
    for (const {parent, node} of leaves) {
      const pieces = ranges.get(node);
      if (!pieces) continue;
      const result: (Text | Element)[] = [];
      let start = 0;
      for (const part of pieces) {
        if (part.start > start) result.push({ type: "text", value: node.value.slice(start, part.start) });
        const selected = part.index === active;
        result.push({
          type: "element",
          tagName: selected ? "mark" : "span",
          properties: {
            ...(selected && {className: ["spokenCue"]}),
            ...(seekable && {dataSentence: part.index}),
            ...(seekable && part.focus && parent.type === "element" && parent.tagName !== "a" &&
              {role: "button", tabIndex: 0, ariaLabel: "Play from " + cues[part.index]}),
          },
          children: [{ type: "text", value: node.value.slice(part.start, part.end) }],
        });
        start = part.end;
      }
      if (start < node.value.length) result.push({type: "text", value: node.value.slice(start)});
      parent.children.splice(parent.children.indexOf(node), 1, ...result);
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

export function highlightSpeech(index?: number, seekable = false) {
  return (tree: Root) => { indexSpeech(tree, index, seekable); };
}
