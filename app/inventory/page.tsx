import { saveDevice } from "@/app/actions-sites";
import InventoryFilter from "@/components/InventoryFilter";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard, siteScope } from "@/lib/guard";
import { CATEGORIES } from "@/lib/inventory";
import { can } from "@/lib/roles";
import { path, type Node } from "@/lib/sites";

type Query = { site?: string; type?: string; vendor?: string; src?: string; q?: string; sort?: string; dir?: string; page?: string; size?: string; msg?: string };
const SORTS: Record<string, string> = { type: "category", name: "hostname", vendor: "vendor", model: "model", serial: "serial", ip: "ip", os: "os", seen: "last_seen" };
const COLS: [string, string][] = [["type", "Type"], ["name", "Name"], ["vendor", "Vendor / model"], ["serial", "Serial"], ["ip", "IP"], ["os", "OS / version"], ["seen", "Last seen"]];

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await guard();
  const q = await searchParams;
  const allowed = await siteScope(user);
  const all = (await db().query("SELECT * FROM node ORDER BY name")).rows as Node[];
  const sites = all.filter((n) => allowed.has(n.id)).map((n) => ({ id: n.id, name: path(all, n.id).map((p) => p.name).join(" / ") }));
  const size = [25, 50, 100, 200].includes(Number(q.size)) ? Number(q.size) : 50;
  const sortKey = q.sort && SORTS[q.sort] ? q.sort : "name", dir = q.dir === "desc" ? "desc" : "asc";

  // One WHERE builder; each facet leaves out its own filter so its counts show what choosing it would give.
  const where = (skip?: string) => {
    const args: unknown[] = [[...allowed]]; const parts = ["(site_id IS NULL OR site_id = ANY($1))"];
    const add = (sql: string, v: unknown) => { args.push(v); parts.push(sql.replace("?", `$${args.length}`)); };
    if (skip !== "type" && q.type) add("category = ?", q.type);
    if (skip !== "vendor" && q.vendor) add("vendor = ?", q.vendor);
    if (skip !== "src" && q.src) parts.push(q.src === "manual" ? "source IS NULL" : `source = '${q.src === "mist" ? "mist" : "velocloud"}'`);
    if (skip !== "site" && q.site) { if (q.site === "none") parts.push("site_id IS NULL"); else add("site_id = ?", Number(q.site)); }
    if (q.q) add(`(hostname ILIKE ? OR vendor ILIKE ? OR model ILIKE ? OR serial ILIKE ? OR ip ILIKE ? OR os ILIKE ? OR version ILIKE ? OR family ILIKE ?)`.replaceAll("?", "$X"), `%${q.q.replace(/[%_]/g, "")}%`);
    return { sql: parts.join(" AND ").replaceAll("$X", `$${args.length}`), args };
  };
  const main = where();
  const total = (await db().query(`SELECT count(*)::int n FROM device WHERE ${main.sql}`, main.args)).rows[0].n as number;
  const pages = Math.max(1, Math.ceil(total / size)), page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  const items = (await db().query(`SELECT * FROM device WHERE ${main.sql} ORDER BY ${SORTS[sortKey]} ${dir} NULLS LAST, id LIMIT ${size} OFFSET ${(page - 1) * size}`, main.args)).rows;
  const facet = async (column: string, skip: string, limit: number) => { const w = where(skip);
    return (await db().query(`SELECT ${column} AS k, count(*)::int n FROM device WHERE ${w.sql} AND ${column} IS NOT NULL AND ${column} <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`, w.args)).rows as { k: string; n: number }[]; };
  const [byType, byVendor] = await Promise.all([facet("category", "type", 14), facet("vendor", "vendor", 10)]);
  const bySrc = (await db().query(`SELECT COALESCE(source, 'manual') AS k, count(*)::int n FROM device WHERE ${where("src").sql} GROUP BY 1 ORDER BY 2 DESC`, where("src").args)).rows as { k: string; n: number }[];
  const vcCount = (await db().query(`SELECT count(*)::int n FROM (SELECT device_id FROM device_member GROUP BY 1 HAVING count(*) > 1) x`)).rows[0].n as number;

  const write = can(user.role, "work.write");
  const found = items.filter((d) => d.source);
  const faces = found.length ? (await db().query("SELECT * FROM device_address WHERE device_id = ANY($1) ORDER BY device_id, role, interface", [found.map((d) => d.id)])).rows : [];
  const parts = found.length ? (await db().query("SELECT * FROM device_member WHERE device_id = ANY($1) ORDER BY device_id, position NULLS LAST, serial", [found.map((d) => d.id)])).rows : [];
  const lastFetch = (await db().query("SELECT max(last_run) AS at FROM fetch_profile")).rows[0];
  const options = sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  const types = CATEGORIES.map((c) => <option key={c}>{c}</option>);
  const link = (patch: Record<string, string | undefined>) => { const n = new URLSearchParams(); const merged: Record<string, string | undefined> = { ...q, msg: undefined, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) n.set(k, v); return `/inventory?${n.toString()}`; };
  const chip = (label: string, key: string, value: string, count: number) => {
    const on = (q as Record<string, string | undefined>)[key] === value;
    return <a key={`${key}${value}`} className={on ? "chip on" : "chip"} href={link({ [key]: on ? undefined : value, page: undefined })}>{label} <b>{count}</b></a>; };

  return (
    <UserShell user={user} title="Inventory" msg={q.msg}>
      <div className="invwrap">
        <div className="kpis">
          <div className="kpi"><span>Matching</span><b>{total.toLocaleString()}</b><small>of all inventory below</small></div>
          <div className="kpi"><span>Discovered</span><b>{bySrc.filter((s) => s.k !== "manual").reduce((a, s) => a + s.n, 0).toLocaleString()}</b><small>{lastFetch.at ? `last fetch ${new Date(lastFetch.at).toLocaleTimeString()}` : "no fetch yet"}</small></div>
          <div className="kpi"><span>Virtual chassis</span><b>{vcCount.toLocaleString()}</b><small>multi-member switches</small></div>
          <div className="kpi"><span>Page</span><b>{page}/{pages}</b><small>{size} per page</small></div>
        </div>
        <InventoryFilter q={q.q ?? ""} size={size}>
          <a className="btn ghost" href="/api/export?what=inventory" download>CSV</a>
          {can(user.role, "integrations.manage") && <a className="btn ghost" href="/admin/orchestrators">Profiles</a>}
          {(q.q || q.type || q.vendor || q.src || q.site) && <a className="btn ghost" href="/inventory">Clear filters</a>}
        </InventoryFilter>
        <div className="chips" aria-label="Type">{byType.map((t) => chip(t.k, "type", t.k, t.n))}</div>
        <div className="chips" aria-label="Vendor and source">
          {byVendor.map((v) => chip(v.k, "vendor", v.k, v.n))}
          <span className="sep" />{bySrc.map((s) => chip(s.k === "manual" ? "Added by hand" : s.k === "mist" ? "Mist" : "VeloCloud", "src", s.k, s.n))}
        </div>
        {write && (
          <details className="addbox"><summary>+ Add inventory item</summary>
            <form className="inline" action={saveDevice} aria-label="Add inventory">
              <label>Type <select name="category">{types}</select></label>
              <label>Name / hostname <input name="hostname" required /></label>
              <label>Site <select name="site"><option value="">Discovered profile (no site)</option>{options}</select></label>
              {[["vendor", "Vendor"], ["model", "Model"], ["serial", "Serial"], ["ip", "IP address"], ["family", "Family"], ["os", "OS"], ["version", "Version"]]
                .map(([name, label]) => <label key={name}>{label} <input name={name} /></label>)}
              <button>Add item</button>
            </form>
          </details>
        )}
        {items.length === 0 ? <p className="note">Nothing matches. <a href="/inventory">Clear filters</a></p> : (
          <div className="tablewrap">
            <table className="grid">
              <thead><tr>{COLS.map(([key, label]) => (
                <th key={key} aria-sort={sortKey === key ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                  <a href={link({ sort: key, dir: sortKey === key && dir === "asc" ? "desc" : "asc", page: undefined })}>{label}{sortKey === key ? (dir === "asc" ? " ▲" : " ▼") : ""}</a></th>))}
                <th>Discovered data</th><th>Site</th></tr></thead>
              <tbody>{items.map((d) => (
                <tr key={d.id}>
                  <td><span className="tag">{d.category}</span></td><td><b>{d.hostname}</b></td><td>{d.vendor} {d.model}</td><td>{d.serial}</td><td>{d.ip}</td><td>{d.os} {d.version}</td>
                  <td>{d.last_seen ? new Date(d.last_seen).toLocaleString() : ""}</td>
                  <td>{d.source ? (() => { const mine = faces.filter((f) => f.device_id === d.id), boxes = parts.filter((m) => m.device_id === d.id); return (<>
                    <span className="badge">{d.source === "mist" ? "Mist" : "Edge"}</span> <span className={`dot ${/connected/i.test(d.extra?.state ?? "") && !/dis/i.test(d.extra?.state ?? "") ? "up" : /offline|disconnected/i.test(d.extra?.state ?? "") ? "down" : ""}`} /> {d.extra?.state} <a href={`/telemetry?device=${d.id}`}>telemetry</a>
                    {boxes.length > 0 && <details><summary>{boxes.length > 1 ? `Virtual chassis: ${boxes.length} physical switches` : "1 physical member"}</summary><table><thead><tr><th>#</th><th>Role</th><th>Model</th><th>Serial</th><th>MAC</th><th>State</th></tr></thead><tbody>{boxes.map((m, i) => (
                      <tr key={i}><td>{m.position ?? ""}</td><td>{m.role}</td><td>{m.model}</td><td>{m.serial}</td><td>{m.mac}</td><td>{m.state}</td></tr>))}</tbody></table></details>}
                    {mine.length > 0 && <details><summary>{mine.length} addresses</summary><table><tbody>{mine.map((f, i) => (
                      <tr key={i}><td>{f.role}</td><td>{f.interface}</td><td>{f.ip}{f.netmask ? ` / ${f.netmask}` : ""}</td><td>{f.gateway}</td><td>{f.wan_name}</td></tr>))}</tbody></table></details>}</>); })() : ""}</td>
                  <td>{write ? (
                    <details><summary>{sites.find((s) => s.id === d.site_id)?.name ?? "Discovered profile"}</summary>
                      <form className="inline" action={saveDevice}><input type="hidden" name="id" value={d.id} />
                        <select name="site" key={d.site_id} aria-label={`Site for ${d.hostname}`} defaultValue={d.site_id ?? ""}><option value="">Discovered profile</option>{options}</select>
                        <button>Move</button></form></details>
                  ) : sites.find((s) => s.id === d.site_id)?.name ?? "Discovered profile"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <nav className="pager" aria-label="Pages">
          <a className={page <= 1 ? "off" : ""} href={link({ page: "1" })}>« First</a><a className={page <= 1 ? "off" : ""} href={link({ page: String(page - 1) })}>‹ Prev</a>
          <span>Rows {total ? (page - 1) * size + 1 : 0}–{Math.min(total, page * size)} of {total.toLocaleString()}</span>
          <a className={page >= pages ? "off" : ""} href={link({ page: String(page + 1) })}>Next ›</a><a className={page >= pages ? "off" : ""} href={link({ page: String(pages) })}>Last »</a>
        </nav>
      </div>
    </UserShell>
  );
}
