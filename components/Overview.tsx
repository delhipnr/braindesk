import LiveRefresh from "./LiveRefresh";
import type { User } from "@/lib/access";
import { db } from "@/lib/db";
import { siteScope } from "@/lib/guard";
import { can } from "@/lib/roles";
import { overdue, visibleItems } from "@/lib/work";

// Live launchpad: counts come from the database each time, limited to the user's sites.
export default async function Overview({ user }: { user: User }) {
  const allowed = [...(await siteScope(user))];
  const one = async (sql: string) => (await db().query(sql, [allowed])).rows[0].n as number;
  const devices = await one("SELECT count(*)::int AS n FROM device WHERE site_id = ANY($1)");
  const unplaced = await one("SELECT count(*)::int AS n FROM device WHERE site_id IS NULL AND $1::int[] IS NOT NULL");
  const drawn = await one("SELECT count(*)::int AS n FROM site_diagram WHERE site_id = ANY($1)");
  const items = await visibleItems(user);
  const open = items.filter((i) => i.status === "open");
  const late = open.filter(overdue).length;
  const tiles: [string, number, string, string, boolean?][] = [
    ["Sites", allowed.length, `${drawn} with a diagram`, "/sites"],
    ["Devices", devices, "placed at sites", "/inventory"],
    ["Discovered", unplaced, "waiting for a site", "/inventory?site=none", unplaced > 0],
    ["Open work", open.length, "items", "/work?tab=all"],
    ["Overdue", late, late ? "need attention" : "all on time", "/work?tab=overdue", late > 0],
    ["My work", open.filter((i) => i.owner_id === user.id).length, "owned by you", "/work"],
  ];
  const scope = "(site_id IS NULL OR site_id = ANY($1))";
  const group = async (col: string, n: number) => (await db().query(`SELECT ${col} AS k, count(*)::int AS n FROM device WHERE ${scope} AND ${col} IS NOT NULL AND ${col} <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT ${n}`, [allowed])).rows as { k: string; n: number }[];
  const [byType, byVendor] = await Promise.all([group("category", 8), group("vendor", 6)]);
  const total = (await db().query(`SELECT count(*)::int AS n, count(source)::int AS found FROM device WHERE ${scope}`, [allowed])).rows[0] as { n: number; found: number };
  const health = (await db().query(`SELECT CASE WHEN lower(extra->>'state') IN ('connected','up') THEN 'Connected' WHEN lower(extra->>'state') IN ('offline','disconnected','down') THEN 'Offline'
      WHEN extra->>'state' IS NULL OR extra->>'state' = '' THEN 'Unknown' ELSE 'Other' END AS k, count(*)::int AS n FROM device WHERE source IS NOT NULL AND ${scope} GROUP BY 1`, [allowed])).rows as { k: string; n: number }[];
  const chassis = (await db().query(`SELECT count(*)::int AS n, COALESCE(sum(c), 0)::int AS boxes FROM (SELECT count(*) AS c FROM device_member GROUP BY device_id HAVING count(*) > 1) x`)).rows[0] as { n: number; boxes: number };
  const feeds = (await db().query("SELECT name, kind, enabled, running, last_status, last_run, edge_count, telemetry_sec, telemetry_status FROM fetch_profile ORDER BY name")).rows;
  const samples = (await db().query("SELECT count(*)::int AS n FROM telemetry WHERE ts > now() - interval '1 hour'")).rows[0].n as number;
  const colour: Record<string, string> = { Connected: "var(--ok)", Offline: "var(--bad)", Other: "var(--wait)", Unknown: "var(--muted)" };
  const sum = health.reduce((a, h) => a + h.n, 0) || 1;
  let acc = 0;
  const donut = health.length ? `conic-gradient(${health.map((h) => { const from = (acc / sum) * 360; acc += h.n; return `${colour[h.k]} ${from}deg ${(acc / sum) * 360}deg`; }).join(", ")})` : "var(--line)";
  const max = (rows: { n: number }[]) => Math.max(1, ...rows.map((r) => r.n));
  const bars = (title: string, rows: { k: string; n: number }[], href: string) => (
    <section className="widget"><h3>{title}</h3>{rows.length === 0 ? <p className="note">No data yet.</p> : rows.map((r) => (
      <a key={r.k} className="bar" href={`/inventory?${href}=${encodeURIComponent(r.k)}`}><span>{r.k}</span><i style={{ width: `${Math.max(3, (r.n / max(rows)) * 100)}%` }} /><b>{r.n.toLocaleString()}</b></a>))}</section>);
  const feed = can(user.role, "audit.read")
    ? (await db().query("SELECT at, actor, action, detail FROM audit_log ORDER BY at DESC LIMIT 8")).rows : [];
  return (
    <>
      <LiveRefresh />
      <p className="note"><span className="beat" />Live · updated {new Date().toLocaleTimeString()}</p>
      <div className="kpis hero">
        <div className="kpi big"><span>Estate</span><b>{total.n.toLocaleString()}</b><small>devices under management</small></div>
        <div className="kpi"><span>Auto-discovered</span><b>{total.found.toLocaleString()}</b><small>{total.n ? Math.round((total.found / total.n) * 100) : 0}% of the estate</small></div>
        <div className="kpi"><span>Virtual chassis</span><b>{chassis.n.toLocaleString()}</b><small>{chassis.boxes.toLocaleString()} physical switches</small></div>
        <div className="kpi"><span>Live samples (1 h)</span><b>{samples.toLocaleString()}</b><small>{feeds.filter((f) => f.telemetry_sec > 0).length} stream(s) on</small></div>
      </div>
      <div className="widgets">
        {bars("Devices by type", byType, "type")}
        {bars("Top vendors", byVendor, "vendor")}
        <section className="widget"><h3>Discovered device health</h3>
          <div className="donutrow"><div className="donut" style={{ background: donut }} role="img" aria-label="Health split"><span>{health.reduce((a, h) => a + h.n, 0).toLocaleString()}</span></div>
            <ul className="legend">{health.map((h) => <li key={h.k}><i style={{ background: colour[h.k] }} />{h.k} <b>{h.n.toLocaleString()}</b></li>)}</ul></div></section>
        <section className="widget"><h3>Data sources</h3>{feeds.length === 0 ? <p className="note">No orchestrator profile yet.</p> : (
          <ul className="sources">{feeds.map((f) => (<li key={f.name}><span className={`dot ${f.last_status === "ok" ? "up" : f.last_status === "error" ? "down" : ""}`} /> <b>{f.name}</b> <span className="badge">{f.kind === "mist" ? "Mist" : "VeloCloud"}</span>
            <small>{f.running ? "fetching…" : f.last_run ? `${f.edge_count.toLocaleString()} devices · ${new Date(f.last_run).toLocaleTimeString()}` : "waiting"}{f.telemetry_sec > 0 ? ` · live ${f.telemetry_sec}s` : ""}</small></li>))}</ul>)}</section>
      </div>
      <ul className="tiles">{tiles.map(([name, count, hint, href, alert]) => (
        <li key={name}><a href={href} className={alert ? "card alert" : "card"}><span>{name}</span><b>{count}</b><span className="note">{hint}</span></a></li>
      ))}</ul>
      {feed.length > 0 && <>
        <h2>Recent activity</h2>
        <ul className="feed">{feed.map((f, i) => <li key={i}><b>{f.actor}</b> {f.action} {f.detail} <span className="note">{f.at.toLocaleString()}</span></li>)}</ul>
      </>}
    </>
  );
}
