import { saveDevice } from "@/app/actions-sites";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard, siteScope } from "@/lib/guard";
import { CATEGORIES } from "@/lib/inventory";
import { can } from "@/lib/roles";
import { path, type Node } from "@/lib/sites";

type Query = { site?: string; type?: string; msg?: string };

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await guard();
  const q = await searchParams;
  const allowed = await siteScope(user);
  const all = (await db().query("SELECT * FROM node ORDER BY name")).rows as Node[];
  const sites = all.filter((n) => allowed.has(n.id)).map((n) => ({ id: n.id, name: path(all, n.id).map((p) => p.name).join(" / ") }));
  const items = (await db().query("SELECT * FROM device ORDER BY category, hostname")).rows.filter((d) =>
    (d.site_id === null || allowed.has(d.site_id)) && (!q.type || d.category === q.type) &&
    (!q.site || (q.site === "none" ? d.site_id === null : d.site_id === Number(q.site))));
  const write = can(user.role, "work.write");
  const found = items.filter((d) => d.source);
  const faces = found.length ? (await db().query("SELECT * FROM device_address WHERE device_id = ANY($1) ORDER BY device_id, role, interface", [found.map((d) => d.id)])).rows : [];
  const parts = found.length ? (await db().query("SELECT * FROM device_member WHERE device_id = ANY($1) ORDER BY device_id, position NULLS LAST, serial", [found.map((d) => d.id)])).rows : [];
  const lastFetch = (await db().query("SELECT max(last_run) AS at, count(*) FILTER (WHERE enabled) AS on FROM fetch_profile")).rows[0];
  const options = sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  const types = CATEGORIES.map((c) => <option key={c}>{c}</option>);

  return (
    <UserShell user={user} title="Inventory" msg={q.msg}>
      {write && (
        <form className="inline" action={saveDevice} aria-label="Add inventory">
          <label>Type <select name="category">{types}</select></label>
          <label>Name / hostname <input name="hostname" required /></label>
          <label>Site <select name="site"><option value="">Discovered profile (no site)</option>{options}</select></label>
          {[["vendor", "Vendor"], ["model", "Model"], ["serial", "Serial"], ["ip", "IP address"], ["family", "Family"], ["os", "OS"], ["version", "Version"]]
            .map(([name, label]) => <label key={name}>{label} <input name={name} /></label>)}
          <button>Add item</button>
        </form>
      )}
      <form className="inline" action="/inventory">
        <label>Show site <select name="site" defaultValue={q.site ?? ""}><option value="">All</option><option value="none">Discovered profile (no site)</option>{options}</select></label>
        <label>Show type <select name="type" defaultValue={q.type ?? ""}><option value="">All</option>{types}</select></label>
        <button>Filter</button>
      </form>
      <p className="note">Discovered devices: {found.length}{lastFetch.at ? ` · last fetch ${new Date(lastFetch.at).toLocaleString()}` : ""}.{" "}
        <a href="/api/export?what=inventory" download>Download CSV</a>{can(user.role, "integrations.manage") && <> · <a href="/admin/orchestrators">Orchestrator profiles</a></>}</p>
      {items.length === 0 ? <p>No inventory items.</p> : (
        <table>
          <thead><tr><th>Type</th><th>Name</th><th>Vendor / model</th><th>Serial</th><th>IP</th><th>OS / version</th><th>Discovered data</th><th>Site</th></tr></thead>
          <tbody>{items.map((d) => (
            <tr key={d.id}>
              <td>{d.category}</td><td>{d.hostname}</td><td>{d.vendor} {d.model}</td><td>{d.serial}</td><td>{d.ip}</td><td>{d.os} {d.version}</td>
              <td>{d.source ? (() => { const mine = faces.filter((f) => f.device_id === d.id), boxes = parts.filter((m) => m.device_id === d.id); return (<>
                <span className="badge">{d.source === "mist" ? "Discovered Mist device" : "Discovered edge"}</span> {d.extra?.state} <a href={`/telemetry?device=${d.id}`}>telemetry</a>
                {boxes.length > 0 && <details><summary>{boxes.length > 1 ? `Virtual chassis: ${boxes.length} physical switches` : "1 physical member"}</summary><table><thead><tr><th>#</th><th>Role</th><th>Model</th><th>Serial</th><th>MAC</th><th>State</th></tr></thead><tbody>{boxes.map((m, i) => (
                  <tr key={i}><td>{m.position ?? ""}</td><td>{m.role}</td><td>{m.model}</td><td>{m.serial}</td><td>{m.mac}</td><td>{m.state}</td></tr>))}</tbody></table></details>}<br /><small>Seen {d.last_seen ? new Date(d.last_seen).toLocaleString() : "?"}{d.extra?.last_contact ? ` · contact ${new Date(d.extra.last_contact).toLocaleString()}` : ""}</small>
                {mine.length > 0 && <details><summary>{mine.length} addresses</summary><table><tbody>{mine.map((f, i) => (
                  <tr key={i}><td>{f.role}</td><td>{f.interface}</td><td>{f.ip}{f.netmask ? ` / ${f.netmask}` : ""}</td><td>{f.gateway}</td><td>{f.wan_name}</td></tr>))}</tbody></table></details>}</>); })() : ""}</td>
              <td>{write ? (
                <form className="inline" action={saveDevice}><input type="hidden" name="id" value={d.id} />
                  <select name="site" key={d.site_id} aria-label={`Site for ${d.hostname}`} defaultValue={d.site_id ?? ""}><option value="">Discovered profile</option>{options}</select>
                  <button>Move</button></form>
              ) : sites.find((s) => s.id === d.site_id)?.name ?? "Discovered profile"}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </UserShell>
  );
}
