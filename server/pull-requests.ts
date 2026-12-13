import { z } from "zod";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { command } from "./process";
import { git, remoteId } from "./git";
import type { PullSuggestion } from "../shared/types";

const oid = z.string().regex(/^[0-9a-f]{40}$/);
const rows = z.array(z.object({
  number: z.number().int().positive(),
  title: z.string(),
  author: z.object({login:z.string()}).nullable(),
  isDraft: z.boolean(),
  changedFiles: z.number().int(),
  updatedAt: z.string(),
  mergedAt: z.string().nullable(),
  baseRefOid: oid,
  headRefOid: oid,
}));

export async function pullSuggestions(checkout: string, state: "open" | "merged",
  list = (repo: string, state: string) => command("gh", [
    "pr", "list", "--repo", "github.com/" + repo, "--state", state,
    "--limit", "40", "--search", "sort:updated-desc",
    "--json", "number,title,author,isDraft,changedFiles,updatedAt,mergedAt,baseRefOid,headRefOid",
  ], {timeout: 12000}),
): Promise<PullSuggestion[]> {
  const cwd = await realpath(checkout.replace(/^~(?=\/|$)/,homedir()));
  const names = (await git(cwd,"remote")).trim().split(/\s+/);
  const remote = names.includes("upstream") ? "upstream" : names.includes("origin") ? "origin" : names[0];
  const id = remoteId(await git(cwd,"remote","get-url",remote));
  const repo = id?.match(/^github\.com\/([\w-]+\/[\w.-]+)$/)?.[1];
  if (!repo) throw Error("PR suggestions require a GitHub checkout.");
  const recent = rows.parse(JSON.parse(await list(repo,state)))
    .filter(p => state === "open" ? !p.mergedAt : !!p.mergedAt)
    .map(p => ({...p, date:p.mergedAt || p.updatedAt}))
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12);
  if (!recent.length) return [];
  const commits = [...new Set(recent.flatMap(p=>[p.baseRefOid,p.headRefOid]))];
  const found = await command("git", ["--no-optional-locks","-C",cwd,"cat-file","--batch-check"],
    {input:commits.join("\n")+"\n", timeout:5000});
  const local = new Set(found.split("\n").filter(line=>line.includes(" commit ")).map(line=>line.split(" ")[0]));
  return recent.map(p => ({
    number:p.number, title:p.title, author:p.author?.login, draft:p.isDraft,
    files:p.changedFiles, date:p.date, url:"https://github.com/"+repo+"/pull/"+p.number,
    missing:[p.baseRefOid,p.headRefOid].filter(sha=>!local.has(sha)),
  }));
}
