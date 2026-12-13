import { useEffect, useState } from "react";
import { ExternalLink, GitMerge, GitPullRequest, RefreshCw } from "lucide-react";
import type { PullSuggestion } from "../shared/types";
import { request } from "./api";
import "./pull-requests.css";

export function PullRequests({checkout, value, select}: {
  checkout: string;
  value: string;
  select: (item: PullSuggestion) => void;
}) {
  const [state, setState] = useState<"open" | "merged">("open");
  const [refresh, reload] = useState(0);
  const [limit, setLimit] = useState(5);
  const [items, setItems] = useState<PullSuggestion[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!checkout) return;
    let current = true;
    setItems(undefined);
    setError("");
    setLimit(5);
    const timer = setTimeout(() => {
      request<PullSuggestion[]>("pull-requests", {checkoutPath:checkout, state})
        .then(list => { if (current) setItems(list); })
        .catch(e => { if (current) setError(e.message); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  },[checkout,state,refresh]);
  if (!checkout) return <p className="hint">Enter a checkout to browse its GitHub pull requests.</p>;
  const merged = state === "merged";
  return <section className="pullPicker step">
    <div className="pullTabs" role="group" aria-label="Browse pull requests">
      <button type="button" aria-pressed={!merged} onClick={()=>setState("open")}><GitPullRequest/>Open</button>
      <button type="button" aria-pressed={merged} onClick={()=>setState("merged")}><GitMerge/>Recently merged</button>
      <button type="button" aria-label="Refresh pull requests" onClick={()=>reload(n=>n+1)}><RefreshCw/></button>
    </div>
    {error ? <p role="status" className="hint">{error}</p> :
      !items ? <p role="status" className="hint">Loading pull requests…</p> :
      !items.length ? <p role="status" className="hint">No {merged ? "merged" : "open"} pull requests found.</p> :
      <div className="pullRows">
        {items.slice(0,limit).map(item=>{
          const selected = value === String(item.number) || value === item.url;
          const date = new Date(item.date);
          return <div key={item.number} className="pullRow">
            <button type="button" aria-pressed={selected} onClick={()=>select(item)}>
              <strong><span>#{item.number}</span> {item.title}</strong>
              <small>
                {item.draft && "Draft · "}{item.author && "@"+item.author+" · "}
                {merged ? "Merged" : "Updated"} <time title={date.toLocaleString()}>{date.toLocaleDateString(undefined,{month:"short",day:"numeric"})}</time>
                {" · "}{item.files} {item.files === 1 ? "file" : "files"}
                {!!item.missing.length && <b title={item.missing.join(", ")}> · Needs fetch</b>}
              </small>
            </button>
            <a href={item.url} target="_blank" rel="noreferrer" aria-label={"Open PR #"+item.number+" on GitHub"}><ExternalLink/></a>
          </div>;
        })}
      </div>}
    {items && items.length>limit && <button type="button" className="disclose" onClick={()=>setLimit(items.length)}>
      Show {items.length-limit} more
    </button>}
  </section>;
}
