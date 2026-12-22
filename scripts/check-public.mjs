// Git supplies one ref update per line on stdin. Inspect every outgoing commit,
// including files introduced and then removed before the tip.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 64 * 1024 * 1024 });
const file = git("rev-parse", "--git-path", "private-terms").toString().trim();
const terms = existsSync(file)
  ? readFileSync(file, "utf8")
      .toLowerCase()
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  : [];
const sensitive =
  /(?:^|\/)(?:\.teacher|\.env(?!\.example$)|teacher\.(?:pack|config)\.local\.json|[^/]*\.(?:sqlite|sqlite3|pem|p12|key|log|bundle)(?:$|-))/i;
const secret =
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\b(?:github_pat_|gh[pousr]_|sk-(?:proj-)?)[\w-]{20,}|\bAKIA[A-Z0-9]{16}|\/(?:Users|home)\/[\w.-]+\//;
function check(value, where) {
  const text = value.toString("utf8");
  const lower = text.toLowerCase();
  if (secret.test(text) || terms.some((term) => lower.includes(term)))
    throw Error("Review possible private content in " + where);
}
const zero = /^0+$/;
const seen = new Set();
for (const update of readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  const [, tip, ref, old] = update.split(" ");
  if (zero.test(tip)) continue;
  check(ref, "destination ref");
  const type = git("cat-file", "-t", tip).toString().trim();
  if (type === "tag") check(git("cat-file", "-p", tip), "tag");
  const end = git("rev-parse", "--verify", tip + "^{commit}")
    .toString()
    .trim();
  const range = zero.test(old) ? end : old + ".." + end;
  const ids = git("rev-list", "--objects", "--no-object-names", range)
    .toString()
    .trim()
    .split("\n")
    .filter((id) => id && !seen.has(id));
  if (!ids.length) continue;
  const batch = execFileSync("git", ["cat-file", "--batch"], {
    input: ids.join("\n") + "\n",
    maxBuffer: 64 * 1024 * 1024,
  });
  let pos = 0;
  for (const oid of ids) {
    const newline = batch.indexOf(10, pos);
    const [id, kind, size] = batch.toString("ascii", pos, newline).split(" ");
    if (id !== oid || !/^\d+$/.test(size))
      throw Error("Could not inspect " + oid);
    pos = newline + 1;
    const data = batch.subarray(pos, pos + Number(size));
    pos += Number(size) + 1;
    seen.add(oid);
    if (kind !== "tree") {
      check(data, kind + " " + oid);
      continue;
    }
    // Tree records contain a mode, a NUL-terminated name and a binary object ID.
    for (let i = 0; i < data.length; ) {
      const end = data.indexOf(0, i);
      if (end < 0) throw Error("Invalid tree " + oid);
      const name = data.toString("utf8", data.indexOf(32, i) + 1, end);
      if (sensitive.test(name))
        throw Error("Blocked local data in tree " + oid);
      check(name, "tree " + oid);
      i = end + 1 + oid.length / 2;
    }
  }
}
