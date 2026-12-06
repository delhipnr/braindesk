import { notFound } from "next/navigation";
import { addEvidence, capture, resolveItem, updateItem } from "@/app/actions-work";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard, siteScope } from "@/lib/guard";
import { can } from "@/lib/roles";
import { loadCatalog, releaseKey, scopeKey, standardFor, today } from "@/lib/rules.mjs";
import { visibleItems } from "@/lib/work";

const localInput = (d: Date | null) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

// Live "affected" list for lifecycle and discovery tasks.
async function affected(key: string, allowed: Set<number>) {
  const catalog = await loadCatalog(db());
  const all = (await db().query("SELECT d.*, n.name AS site FROM device d JOIN node n ON n.id=d.site_id ORDER BY n.name, d.hostname")).rows;
  const [kind, rest] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const release = kind === "eoe" ? catalog.releases.find((r) => r.id === Number(rest.split(":")[0])) : null;
  const wanted = release ? releaseKey(release) : rest;
  const devices = all.filter((d) => allowed.has(d.site_id) && releaseKey(d) === wanted);
  const standard = release ? standardFor(catalog, scopeKey(release), today()) : null;
  const known = catalog.releases.find((r) => releaseKey(r) === wanted);
  const missing = known ? ["end_engineering", "end_support", "end_life", "source"].filter((k) => !known[k as keyof typeof known]) : ["catalog entry", "dates", "source"];
  return { devices, standard, release, missing };
}

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const user = await guard();
  const id = Number((await params).id);
  const items = await visibleItems(user);
  const item = items.find((i) => i.id === id);
  if (!item) notFound();
  const write = can(user.role, "work.write");
  const users = (await db().query(`SELECT id, name FROM "user" WHERE role IN ('root','administrator','standard') ORDER BY name`)).rows;
  const fields = (await db().query("SELECT * FROM custom_field WHERE NOT hidden ORDER BY label")).rows;
  const history = (await db().query("SELECT * FROM work_history WHERE item_id=$1 ORDER BY id", [id])).rows;
  const evidence = (await db().query("SELECT * FROM work_evidence WHERE item_id=$1 ORDER BY id", [id])).rows;
  const info = item.event_key ? await affected(item.event_key, await siteScope(user)) : null;
  const links = items.filter((i) => i.parent_id === id || i.id === item.parent_id);
  return (
    <UserShell user={user} title={`#${item.id} ${item.title}`} msg={(await searchParams).msg}>
      <p>{item.kind.replace("_", " ")} · source {item.source} · {item.status} · {item.site ?? "no site"} {item.device ?? ""} · by {item.created_by} {item.created_at.toLocaleString()}</p>
      {item.status === "resolved" && <p>Resolved by {item.resolved_by} on {item.resolved_at?.toLocaleString()}: {item.resolution}</p>}
      {info && (
        <section className="card">
          <h2>Affected: {info.devices.length} devices, {new Set(info.devices.map((d) => d.site_id)).size} sites</h2>
          {info.release && <p>Milestone: end of engineering {info.release.end_engineering}. Current standard: {info.standard?.version ?? "none"}.</p>}
          {info.missing.length > 0 && <p>Missing: {info.missing.join(", ").replaceAll("_", " ")}</p>}
          <ul>{info.devices.map((d) => <li key={d.id}><a href={`/sites?node=${d.site_id}`}>{d.site}</a> · {d.hostname} · {d.version}</li>)}</ul>
        </section>
      )}
      <form className="inline" action={updateItem}>
        <input type="hidden" name="id" value={id} />
        <fieldset disabled={!write} className="inline">
          <label>Type <select name="kind" defaultValue={item.kind}><option value="observation">Not classified</option><option value="task">Task</option>
            <option value="process_gap">Process gap</option><option value="damage">Potential damage</option></select></label>
          <label>Owner <select name="owner" defaultValue={item.owner_id ?? ""}><option value="">Unassigned</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label className="grow">Next action <input name="next_action" defaultValue={item.next_action ?? ""} /></label>
          <label>Due <input type="datetime-local" name="due_at" defaultValue={localInput(item.due_at)} /></label>
          <label>Actual impact <input name="impact" defaultValue={item.impact ?? ""} /></label>
          {fields.map((f) => (
            <label key={f.key}>{f.label}{" "}
              {f.type === "select"
                ? <select name={`custom.${f.key}`} defaultValue={item.custom[f.key] ?? ""}><option />{f.options.map((o: string) => <option key={o}>{o}</option>)}</select>
                : <input name={`custom.${f.key}`} type={f.type} defaultValue={item.custom[f.key] ?? ""} />}
            </label>
          ))}
          <button>Save</button>
        </fieldset>
      </form>
      {links.length > 0 && <p>Linked: {links.map((l) => <a key={l.id} href={`/work/${l.id}`}> #{l.id} {l.title} </a>)}</p>}
      {write && <>
        <form className="inline" action={capture}><input type="hidden" name="parent" value={id} /><input type="hidden" name="kind" value="task" />
          <label className="grow">Follow-up task <input name="title" required defaultValue={item.title} /></label><button>Link follow-up</button></form>
        <form className="inline" action={addEvidence}><input type="hidden" name="id" value={id} />
          <label className="grow">Evidence (note or link) <input name="note" required /></label><button>Add evidence</button></form>
        {item.status === "open" && <form className="inline" action={resolveItem}><input type="hidden" name="id" value={id} />
          <label className="grow">What resolved it <input name="resolution" required /></label><button>Resolve</button></form>}
      </>}
      {evidence.length > 0 && <><h2>Evidence</h2><ul>{evidence.map((e) => <li key={e.id}>{e.note} · {e.added_by}</li>)}</ul></>}
      <h2>History</h2>
      <ul>{history.map((h) => <li key={h.id}>{h.at.toLocaleString()} · {h.actor} · {h.note}</li>)}</ul>
    </UserShell>
  );
}
