import LiveRefresh from "@/components/LiveRefresh";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { can } from "@/lib/roles";

const at = (d: Date | string) => new Date(d).toLocaleString();
type Query = { device?: string; kind?: string; msg?: string };
const show = (v: unknown) => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v ?? ""));

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await guard();
  const q = await searchParams;
  const id = Number(q.device) || 0;

  if (!id) {
    const rows = (await db().query(`SELECT d.id, d.hostname, d.category, d.source, count(*) AS samples, max(t.ts) AS last, min(t.ts) AS first,
        string_agg(DISTINCT t.kind, ', ') AS kinds FROM telemetry t JOIN device d ON d.id = t.device_id GROUP BY d.id ORDER BY max(t.ts) DESC LIMIT 300`)).rows;
    return (
      <UserShell user={user} title="Telemetry" msg={q.msg}>
        <LiveRefresh />
        <p>Live samples saved by the collectors (switch them on per profile in Orchestrators: &quot;Live telemetry every N seconds&quot;).{" "}
          {can(user.role, "settings.manage") && <><a href="/api/export?what=telemetry&hours=24" download>Download last 24 h (CSV)</a> · </>}
          Samples older than the retention (default 30 days) are removed.</p>
        {rows.length === 0 ? <p>No samples yet. Add a profile with telemetry on, then wait for the first fetch.</p> : (
          <table>
            <thead><tr><th>Device</th><th>Type</th><th>Kinds</th><th>Samples</th><th>First</th><th>Last</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td><a href={`/telemetry?device=${r.id}`}>{r.hostname}</a></td><td>{r.category}</td><td>{r.kinds}</td><td>{r.samples}</td><td>{at(r.first)}</td><td>{at(r.last)}</td></tr>))}</tbody>
          </table>
        )}
      </UserShell>
    );
  }

  const device = (await db().query("SELECT id, hostname, category, model, serial, ip FROM device WHERE id=$1", [id])).rows[0];
  const kinds = (await db().query("SELECT DISTINCT kind FROM telemetry WHERE device_id=$1 ORDER BY 1", [id])).rows.map((r) => r.kind as string);
  const kind = q.kind && kinds.includes(q.kind) ? q.kind : kinds[0];
  const latest = kind ? (await db().query("SELECT ts, data FROM telemetry WHERE device_id=$1 AND kind=$2 ORDER BY ts DESC LIMIT 1", [id, kind])).rows[0] : null;
  const history = kind ? (await db().query("SELECT ts, data->'metrics' AS m FROM telemetry WHERE device_id=$1 AND kind=$2 ORDER BY ts DESC LIMIT 15", [id, kind])).rows : [];
  const snaps = (await db().query("SELECT endpoint, http_status, ts, payload FROM api_snapshot WHERE device_id=$1 ORDER BY endpoint", [id])).rows;
  const metrics = Object.entries((latest?.data?.metrics ?? {}) as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  const items = (latest?.data?.items ?? []) as Record<string, unknown>[];
  const columns = items.length ? [...new Set(items.flatMap((r) => Object.keys(r)))].slice(0, 12) : [];
  const historyKeys = [...new Set(history.flatMap((h) => Object.keys(h.m ?? {})))].slice(0, 8);

  return (
    <UserShell user={user} title={`Telemetry: ${device?.hostname ?? id}`} msg={q.msg}>
      <LiveRefresh />
      <p><a href="/telemetry">All devices</a> · {device?.category} {device?.model} {device?.serial} {device?.ip}</p>
      <p>{kinds.map((k) => <a key={k} className="btn" href={`/telemetry?device=${id}&kind=${k}`}>{k === kind ? `● ${k}` : k}</a>)}</p>
      {!latest ? <p>No samples for this device yet.</p> : (<>
        <h2>{kind} — latest sample {at(latest.ts)}</h2>
        {latest.data?.error && <p className="note">The API refused this call: {show(latest.data.error)} (HTTP {latest.data.http}). The account may lack a privilege.</p>}
        {metrics.length > 0 && <table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>{metrics.map(([k, v]) => <tr key={k}><td>{k}</td><td>{show(v)}</td></tr>)}</tbody></table>}
        {items.length > 0 && <><h3>Rows ({items.length})</h3><table><thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{items.map((r, i) => <tr key={i}>{columns.map((c) => <td key={c}>{show(r[c])}</td>)}</tr>)}</tbody></table></>}
        {historyKeys.length > 0 && <><h3>Last {history.length} samples</h3><table><thead><tr><th>Time</th>{historyKeys.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{history.map((h, i) => <tr key={i}><td>{at(h.ts)}</td>{historyKeys.map((c) => <td key={c}>{show(h.m?.[c])}</td>)}</tr>)}</tbody></table></>}
      </>)}
      {snaps.length > 0 && <><h2>Raw API answers (latest of each call)</h2>{snaps.map((s) => (
        <details key={s.endpoint}><summary>{s.endpoint} — HTTP {s.http_status} — {at(s.ts)}</summary>
          <pre style={{ maxHeight: 400, overflow: "auto" }}>{JSON.stringify(s.payload, null, 1).slice(0, 40000)}</pre></details>))}</>}
    </UserShell>
  );
}
