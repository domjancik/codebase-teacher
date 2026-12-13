import type { Element, Root, Text } from "hast";

// GitHub owners verified against the Sample checkout remotes. This also
// includes infrastructure repositories with no selectable lesson tracks.
const owners = new Map<string, string>();
for (const name of ["demo-mono","demo-cd","demo-infra"]) owners.set(name,"sample-org");
owners.set("demo-db","sample-team");
const mention = new RegExp(
  String.raw`(?<![\w./@-])(?:(sample-org|sample-team)/)?(${[...owners.keys()].join("|")})(?![\w/-]|\.\w)`,
  "gi",
);

export function repositoryParts(text: string) {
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
