"use client";

import { useState } from "react";
import { quickAdd, renameNode } from "@/app/actions-sites";

type Item = { id: number; name: string; type: string; depth: number };
const CHILD: Record<string, string> = { organization: "region", region: "country", country: "site" };

export default function SiteTree({ nodes, manage }: { nodes: Item[]; manage: boolean }) {
  const [edit, setEdit] = useState<{ id: number; mode: "add" | "rename" } | null>(null);
  const [closed, setClosed] = useState<number[]>([]);
  const [message, setMessage] = useState("");

  async function save(form: FormData) {
    const error = await (edit?.mode === "rename" ? renameNode : quickAdd)(form);
    setMessage(error);
    if (!error) setEdit(null);
  }
  const box = (id: number, label: string, value = "") => (
    <form action={save}>
      <input type="hidden" name="id" value={id || ""} />
      <input name="name" aria-label={label} placeholder={label} defaultValue={value} required maxLength={100} autoFocus
        onKeyDown={(e) => e.key === "Escape" && setEdit(null)} />
    </form>
  );

  let hideBelow = Infinity; // depth of the collapsed branch being skipped
  return (
    <nav aria-label="Sites">
      <div className="tree-row">
        <span className="note" style={{ flex: 1 }}>Sites</span>
        {manage && <button title="Add organization" aria-label="Add organization" onClick={() => setEdit({ id: 0, mode: "add" })}>+</button>}
      </div>
      {edit?.id === 0 && box(0, "New organization")}
      {nodes.length === 0 && <p className="note">No sites yet.</p>}
      {nodes.map((n) => {
        if (n.depth > hideBelow) return null;
        const shut = closed.includes(n.id);
        hideBelow = shut ? n.depth : Infinity;
        const parent = !!CHILD[n.type];
        return (
          <div key={n.id} style={{ paddingLeft: n.depth * 12 }}>
            <div className="tree-row">
              {parent ? <button aria-label={`${shut ? "Open" : "Close"} ${n.name}`} aria-expanded={!shut}
                onClick={() => setClosed(shut ? closed.filter((id) => id !== n.id) : [...closed, n.id])}>{shut ? "▸" : "▾"}</button> : <span>•</span>}
              <a href={`/sites?node=${n.id}`} title={n.name}>{n.name}</a>
              {manage && parent && <button title={`Add ${CHILD[n.type]}`} aria-label={`Add ${CHILD[n.type]} under ${n.name}`}
                onClick={() => { setEdit({ id: n.id, mode: "add" }); setClosed(closed.filter((id) => id !== n.id)); }}>+</button>}
              {manage && <button title="Rename" aria-label={`Rename ${n.name}`} onClick={() => setEdit({ id: n.id, mode: "rename" })}>✎</button>}
            </div>
            {edit?.id === n.id && (edit.mode === "rename" ? box(n.id, "New name", n.name) : box(n.id, `New ${CHILD[n.type]}`))}
          </div>
        );
      })}
      {message && <p role="status" className="note">{message}</p>}
    </nav>
  );
}
