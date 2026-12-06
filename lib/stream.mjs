// Keeps one long-running collector per profile that has "telemetry every N seconds" switched on, and stores what it prints.
import { spawn } from "node:child_process";
import { collectorArgs, collectorEnv } from "./orch.mjs";
import { decrypt } from "./secret.mjs";

const stamp = () => new Date().toTimeString().slice(0, 8);

export function createStreamer(pool) {
  const running = new Map(); // profile id -> { sig, child, ... }
  let lastPurge = 0;

  const status = (id, text) => pool.query("UPDATE fetch_profile SET telemetry_status=$2, telemetry_at=now() WHERE id=$1", [id, text.slice(0, 300)]).catch(() => {});

  async function chooseEdges(profile) {
    const rows = (await pool.query(`SELECT id, hostname, external_key, extra->>'state' AS state FROM device WHERE source='velocloud' AND external_key LIKE $1 ORDER BY hostname`,
      [`velocloud:${profile.id}:%`])).rows;
    const edgeId = (r) => Number(r.external_key.split(":").pop());
    const wanted = profile.watch.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
    const picked = wanted.length
      ? rows.filter((r) => wanted.includes(r.hostname.toLowerCase()) || wanted.includes(String(edgeId(r))))
      : rows.filter((r) => r.state === "CONNECTED");
    return picked.slice(0, profile.telemetry_limit).map((r) => ({ id: edgeId(r), name: r.hostname, device: r.id }));
  }

  async function start(profile, sig) {
    let edges = [], extra = { STREAM_SEC: String(profile.telemetry_sec) };
    if (profile.kind === "velocloud") {
      edges = await chooseEdges(profile);
      if (!edges.length) return status(profile.id, "No edges to watch yet. Run a fetch first, or list edge names in Watch.");
      extra.STREAM_EDGES = JSON.stringify(edges.map(({ id, name }) => ({ id, name })));
    }
    const password = decrypt(profile.password_enc);
    const tag = `[${stamp()}] [stream ${profile.name}]`;
    const child = spawn(process.env.PYTHON || "python", collectorArgs(profile, "stream"), { env: collectorEnv(profile, password, extra), windowsHide: true });
    const entry = { sig, child, buffer: [], rows: 0, lastLine: "", ids: new Map(edges.map((e) => [String(e.id), e.device])), stop: false };
    running.set(profile.id, entry);
    console.log(`${tag} started: every ${profile.telemetry_sec}s${edges.length ? `, ${edges.length} edges` : ""}`);
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; let i; while ((i = out.indexOf("\n")) >= 0) { const line = out.slice(0, i); out = out.slice(i + 1); if (line.trim()) handle(profile, entry, line); } });
    child.stderr.on("data", (d) => {
      err += d; let i;
      while ((i = err.indexOf("\n")) >= 0) {
        const line = err.slice(0, i).replaceAll(password, "***").trim(); err = err.slice(i + 1);
        if (line) { console.log(`${tag} ${line}`); if (line.startsWith("ERROR ")) entry.lastLine = line.slice(6); }
      }
    });
    child.on("error", (e) => { entry.lastLine = `Could not start Python: ${e.message}`; });
    child.on("close", async () => {
      await flush(profile, entry);
      if (running.get(profile.id) === entry) running.delete(profile.id); // the next tick starts it again (with a pause)
      if (!entry.stop) { entry.retryAt = Date.now() + 15_000; retry.set(profile.id, entry.retryAt); await status(profile.id, `Stopped: ${entry.lastLine || "the collector exited"}. Retrying shortly.`); console.log(`${tag} collector exited; retry in 15 s`); }
    });
    entry.timer = setInterval(() => flush(profile, entry), 1000);
  }

  const retry = new Map();

  async function deviceFor(profile, entry, key) {
    if (entry.ids.has(key)) return entry.ids.get(key);
    if (profile.kind !== "mist") return null;
    const r = (await pool.query("SELECT id FROM device WHERE external_key=$1", [`mist:${profile.id}:${key}`])).rows[0];
    entry.ids.set(key, r?.id ?? null);
    return r?.id ?? null;
  }

  async function handle(profile, entry, line) {
    let o;
    try { o = JSON.parse(line); } catch { return; }
    if (o.snapshot) { // raw answer of an API call that is not tied to a device
      return pool.query(`INSERT INTO api_snapshot (profile_id, device_id, endpoint, http_status, payload) VALUES ($1,NULL,$2,$3,$4)
        ON CONFLICT (profile_id, device_id, endpoint) DO UPDATE SET http_status=EXCLUDED.http_status, payload=EXCLUDED.payload, ts=now()`, [profile.id, o.snapshot, o.http, JSON.stringify(o.payload)]).catch(() => {});
    }
    const device = await deviceFor(profile, entry, String(o.edge ?? o.device));
    if (!device) return;
    if (o.raw !== undefined)
      pool.query(`INSERT INTO api_snapshot (profile_id, device_id, endpoint, http_status, payload) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (profile_id, device_id, endpoint) DO UPDATE SET http_status=EXCLUDED.http_status, payload=EXCLUDED.payload, ts=now()`,
        [profile.id, device, o.endpoint ?? o.kind, o.http, JSON.stringify(o.raw)]).catch(() => {});
    entry.buffer.push([device, o.ts, o.kind, JSON.stringify(o.error ? { error: o.error, http: o.http } : { metrics: o.metrics ?? {}, items: o.items ?? [] })]);
    if (entry.buffer.length >= 300) await flush(profile, entry);
  }

  async function flush(profile, entry) {
    if (!entry.buffer.length) return;
    const rows = entry.buffer.splice(0);
    try {
      await pool.query(`INSERT INTO telemetry (device_id, ts, kind, data) SELECT * FROM unnest($1::int[], $2::timestamptz[], $3::text[], $4::jsonb[])`,
        [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2]), rows.map((r) => r[3])]);
      entry.rows += rows.length;
      if (Date.now() - (entry.statusAt ?? 0) > 10_000) { entry.statusAt = Date.now(); await status(profile.id, `Streaming every ${profile.telemetry_sec}s. ${entry.rows} samples saved since start; last at ${stamp()}.`); }
    } catch (error) {
      console.error(`[stream ${profile.name}] could not save ${rows.length} samples: ${error.message}`);
    }
  }

  function stopEntry(id) {
    const e = running.get(id);
    if (!e) return;
    e.stop = true; clearInterval(e.timer); e.child.kill(); running.delete(id);
  }

  return {
    async tick() {
      const rows = (await pool.query(`SELECT *, md5(kind||url||username||password_enc||telemetry_sec||telemetry_limit||watch||settings::text) AS sig
        FROM fetch_profile WHERE enabled AND telemetry_sec > 0`)).rows;
      const ids = new Set(rows.map((r) => r.id));
      for (const id of [...running.keys()]) if (!ids.has(id) || running.get(id).sig !== rows.find((r) => r.id === id)?.sig) stopEntry(id);
      for (const p of rows) if (!running.has(p.id) && (retry.get(p.id) ?? 0) <= Date.now()) { retry.delete(p.id); await start(p, p.sig).catch((e) => status(p.id, `Could not start: ${e.message}`)); }
      await pool.query("UPDATE fetch_profile SET telemetry_status='Off' WHERE telemetry_sec=0 AND telemetry_status IS DISTINCT FROM 'Off'");
      if (Date.now() - lastPurge > 3_600_000) { // keep the table from growing forever (setting: telemetry_days, default 30)
        lastPurge = Date.now();
        const days = Number((await pool.query("SELECT value FROM app_setting WHERE key='telemetry_days'")).rows[0]?.value) || 30;
        const r = await pool.query("DELETE FROM telemetry WHERE ts < now() - make_interval(days => $1)", [days]);
        if (r.rowCount) console.log(`[${stamp()}] removed ${r.rowCount} telemetry samples older than ${days} days`);
      }
    },
    stopAll() { for (const id of [...running.keys()]) stopEntry(id); },
  };
}
