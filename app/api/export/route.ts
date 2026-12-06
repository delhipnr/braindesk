import { audit, requireApi } from "@/lib/access";
import { Pool } from "pg";

// Tables that hold passwords, sessions or one-time tokens are never exported.
const SKIP = new Set(["account", "session", "verification", "auth_link", "login_throttle", "mail_log", "telemetry", "api_snapshot"]); // telemetry has its own download (?what=telemetry)
const HIDE: Record<string, string[]> = { fetch_profile: ["password_enc"], user: ["emailVerified"] };
const csv = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

export async function GET(request: Request) {
  const user = await requireApi(request, "settings.manage");
  if (user instanceof Response) return user;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 }); // no short timeout: exports can be large
  try { return await build(request, pool, user.username); } finally { await pool.end(); }
}

async function build(request: Request, pool: Pool, who: string) {
  const day = new Date().toISOString().slice(0, 10);
  if (new URL(request.url).searchParams.get("what") === "inventory") {
    const rows = (await pool.query(`SELECT d.category, d.hostname, d.vendor, d.model, d.serial, d.ip, d.family, d.os, d.version,
      COALESCE(n.name, 'Discovered profile') AS site, d.source, d.last_seen FROM device d LEFT JOIN node n ON n.id = d.site_id ORDER BY d.category, d.hostname`)).rows;
    const cols = rows.length ? Object.keys(rows[0]) : [];
    await audit(who, "data.export", "inventory csv");
    return new Response([cols.join(","), ...rows.map((r) => cols.map((c) => csv(r[c])).join(","))].join("\r\n"),
      { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="braindesk-inventory-${day}.csv"` } });
  }
  if (new URL(request.url).searchParams.get("what") === "telemetry") {
    const hours = Math.max(1, Math.min(720, Number(new URL(request.url).searchParams.get("hours")) || 24));
    const rows = (await pool.query(`SELECT t.ts, d.hostname, t.kind, m.key AS metric, m.value #>> '{}' AS value FROM telemetry t JOIN device d ON d.id = t.device_id
      CROSS JOIN LATERAL jsonb_each(t.data->'metrics') m WHERE t.ts > now() - make_interval(hours => $1) ORDER BY t.ts DESC LIMIT 500000`, [hours])).rows;
    await audit(who, "data.export", `telemetry csv ${hours}h`);
    return new Response(["ts,device,kind,metric,value", ...rows.map((r) => [r.ts.toISOString(), r.hostname, r.kind, r.metric, r.value].map(csv).join(","))].join("\r\n"),
      { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="braindesk-telemetry-${day}.csv"` } });
  }
  const names = (await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1`)).rows
    .map((r) => r.table_name as string).filter((n) => !SKIP.has(n) && !n.startsWith("schema_"));
  const tables: Record<string, unknown[]> = {};
  for (const name of names) {
    const rows = (await pool.query(`SELECT * FROM "${name}"`)).rows;
    for (const hidden of HIDE[name] ?? []) rows.forEach((r) => delete r[hidden]);
    tables[name] = rows;
  }
  await audit(who, "data.export", `${names.length} tables`);
  return new Response(JSON.stringify({ app: "BrainDesk", exported_at: new Date().toISOString(), tables }),
    { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="braindesk-export-${day}.json"` } });
}
