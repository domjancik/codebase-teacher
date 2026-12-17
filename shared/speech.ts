import type { Concept } from "./types";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";
import type { Element, Root, Text } from "hast";

type Term = {term: string; start: number};
type Lookup = (sentence: string) => Term[];
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
const blocks = new Set(["p", "li", "ul", "ol", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "br", "hr"]);

// Use the same rendered text for synthesis and highlighting. A sentence can
// cross links, emphasis and inline code while retaining their markup.
function indexSpeech(tree: Root, active?: number, seekable = false, concepts?: Concept[], lookup?: Lookup) {
  const cues: string[] = [];
  const terms: Term[][] = [];
  let leaves: { parent: Root | Element; node: Text; offset: number }[] = [];
  let text = "";
  function flush() {
    // Split each text node once even if it contains several playable sentences.
    const ranges = new Map<Text, {start: number; end: number; index: number; focus: boolean; offset: number}[]>();
    for (const { segment, index } of sentences.segment(text)) {
      const spoken = segment.trim();
      if (!spoken) continue;
      if (concepts || seekable || cues.length === active) {
        const start = index + segment.indexOf(spoken);
        const end = start + spoken.length;
        let focus = true;
        for (const { node, offset } of leaves) {
          const a = Math.max(0, start - offset);
          const b = Math.min(node.value.length, end - offset);
          if (a >= b) continue;
          const pieces = ranges.get(node) ?? [];
          pieces.push({start: a, end: b, index: cues.length, focus, offset: offset + a - start});
          ranges.set(node, pieces);
          focus = false;
        }
      }
      if (lookup) terms.push(lookup(spoken));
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
            ...(concepts && {dataCue: part.index}),
            ...(selected && {className: ["spokenCue"]}),
            ...(seekable && {dataSentence: part.index}),
            ...(seekable && part.focus && parent.type === "element" && parent.tagName !== "a" &&
              {role: "button", tabIndex: 0, ariaLabel: "Play from " + cues[part.index]}),
          },
          children: highlightTerms(node.value.slice(part.start, part.end), part.offset, cues[part.index], part.index, concepts, parent.type === "element" && parent.tagName === "a" ? [] : terms[part.index]),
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

export function highlightSpeech(index?: number, seekable = false, concepts?: Concept[], lookup?: Lookup) {
  return (tree: Root) => { indexSpeech(tree, index, seekable, concepts, lookup); };
}

// Keep the original Markdown ancestors of a single spoken sentence. Matching
// by cue index also handles repeated text and sentences split across elements.
export function captionSpeech(index: number) {
  return (tree: Root) => {
    indexSpeech(tree, index);
    function keep(parent: Root | Element) {
      parent.children = parent.children.filter((child): child is Element => {
        if (child.type !== "element") return false;
        if (child.tagName === "mark") {
          child.tagName = "span";
          child.properties = {};
          return true;
        }
        keep(child);
        return child.children.length > 0;
      });
    }
    keep(tree);
  };
}

// Intersect the saved phrase with each Markdown leaf, preserving speech anchors.
function highlightTerms(value: string, offset: number, sentence: string, cue: number, concepts?: Concept[], terms: Term[] = []): (Text | Element)[] {
  const saved = concepts?.filter(c => c.cue === cue && c.context === sentence);
  if (!saved?.length && !terms.length) return [{type:"text", value}];
  const marked = new Uint8Array(value.length);
  for (const concept of saved ?? []) {
    const start = concept.start - offset;
    marked.fill(1, Math.max(0, start), Math.max(0, start + concept.term.length));
  }
  const hints: (Term | undefined)[] = new Array(value.length);
  for (const item of terms) {
    const start = item.start - offset;
    hints.fill(item, Math.max(0, start), Math.max(0, start + item.term.length));
  }
  const nodes: (Text | Element)[] = [];
  for (let start = 0; start < value.length;) {
    let end = start + 1;
    while (end < value.length && marked[end] === marked[start] && hints[end] === hints[start]) end++;
    const text: Text = {type:"text", value:value.slice(start,end)};
    const hint = hints[start];
    const child: Element | Text = marked[start]
      ? {type:"element",tagName:"span",properties:{className:["savedTerm"]},children:[text]} : text;
    nodes.push(hint ? {
      type:"element", tagName:"span", children:[child],
      properties: {
        dataTerm: hint.term, dataStart: hint.start,
        ...(hint.start === offset + start && {role:"button",tabIndex:0,ariaLabel:"Explain " + hint.term}),
      },
    } : child);
    start = end;
  }
  return nodes;
}
