import type { Element, Root, Text } from "hast";

const owners = new Map<string, string>();
let mention: RegExp | undefined;

export function setRepositoryLinks(links: Record<string,string> = {}) {
  owners.clear();
  for (const [id, owner] of Object.entries(links))
    if (/^[a-z0-9_-]+$/.test(id) && /^[a-z0-9_-]+$/.test(owner)) owners.set(id,owner);
  mention = owners.size ? new RegExp(
    String.raw`(?<![\w./@-])(?:([\w-]+)/)?(${[...owners.keys()].join("|")})(?![\w/-]|\.\w)`, "gi"
  ) : undefined;
}

export function repositoryParts(text: string) {
  if (!mention) return [{text}] as {text:string;href?:string}[];
  const parts: { text: string; href?: string }[] = [];
  let from = 0;
  for (const match of text.matchAll(mention)) {
    const name = match[2].toLowerCase();
    const owner = owners.get(name);
    if (!owner || (match[1] && match[1].toLowerCase() !== owner)) continue;
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ text: match[0], href: `https://github.com/${owner}/${name}` });
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

const linkProps = (href: string) => ({
  href, target: "_blank", rel: "noopener noreferrer",
  title: "Open " + href.slice("https://github.com/".length) + " on GitHub",
});

export function RepositoryText({ text }: { text: string }) {
  return repositoryParts(text).map((part, i) => part.href
    ? <a key={i} className="repoLink" {...linkProps(part.href)}>{part.text}</a>
    : part.text);
}

// Split Markdown leaves before speech indexing so links preserve cue offsets.
export function linkRepositories() {
  function visit(parent: Root | Element) {
    for (const child of [...parent.children]) {
      if (child.type === "element") {
        if (!["a", "pre"].includes(child.tagName)) visit(child);
      } else if (child.type === "text") {
        const parts = repositoryParts(child.value);
        if (!parts.some(p => p.href)) continue;
        const nodes = parts.map(({ text, href }): Element | Text => {
          const leaf: Text = { type: "text", value: text };
          return href ? {
            type: "element", tagName: "a", children: [leaf],
            properties: { ...linkProps(href), rel: ["noopener", "noreferrer"], className: ["repoLink"] },
          } : leaf;
        });
        parent.children.splice(parent.children.indexOf(child), 1, ...nodes);
      }
    }
  }
  return visit;
}
