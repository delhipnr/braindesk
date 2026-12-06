// Runs scripts/velocloud_fetch.py for due orchestrator profiles and saves the edges as discovered inventory.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decrypt } from "./secret.mjs";

const script = (name) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
const LIMIT_MS = 25 * 60_000;

const stamp = () => new Date().toTimeString().slice(0, 8);
export const log = (profile, text) => console.log(`[${stamp()}] [fetch ${profile.name}] ${text}`);

// What a collector script gets to see: no database address, no app secret. Only this profile's own login.
export function collectorEnv(profile, password, extra = {}) {
  const { DATABASE_URL, BETTER_AUTH_SECRET, ...env } = process.env;
  const s = profile.settings ?? {};
  const own = profile.kind === "mist"
    ? { MIST_BASE: `${profile.url}/api/v1`, ORG_ID: profile.username, MIST_TOKEN: password, MIST_VERIFY: s.verify_tls === false ? "0" : "1", MIST_CA: s.ca_cert ?? "", MIST_WATCH: profile.watch ?? "", MIST_LIMIT: String(profile.telemetry_limit ?? 10) }
    : { ORCH_URL: profile.url, USERNAME1: profile.username, PASSWORD1: password };
  return { ...env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", ...own, ...extra };
}
export const collectorArgs = (profile, mode) => profile.kind === "mist" ? [script("mist.py"), `--${mode}`] : [script(mode === "stream" ? "velocloud_stream.py" : "velocloud_fetch.py")];

export function runPython(profile, password) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON || "python", collectorArgs(profile, "once"), { env: collectorEnv(profile, password), windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("The fetch took too long and was stopped.")); }, LIMIT_MS);
    child.stdout.on("data", (d) => { out += d; });
    let partial = "";
    child.stderr.on("data", (d) => { // show the script's progress lines live (the password is masked)
      err = (err + d).slice(-2000);
      const lines = (partial + d).split(/\r?\n/);
      partial = lines.pop();
      for (const line of lines) if (line.trim()) log(profile, line.replaceAll(password, "***"));
    });
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`Could not start Python: ${e.message}`)); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const lines = err.trim().split(/\r?\n/).filter(Boolean);
        const last = lines.reverse().find((l) => l.startsWith("ERROR ")) ?? lines[0];
        return reject(new Error(last?.replace(/^ERROR /, "").replaceAll(password, "***") || `Fetch failed (exit ${code}).`));
      }
      try { const parsed = JSON.parse(out); const edges = parsed.edges ?? parsed.devices; log(profile, `JSON received from Python: ${out.length} bytes, ${edges.length} ${profile.kind === "mist" ? "devices" : "edges"}`); resolve(edges); }
      catch { reject(new Error("The fetch returned unreadable data.")); }
    });
  });
}

const UPSERT = `INSERT INTO device (site_id, hostname, vendor, family, os, version, category, model, serial, ip, source, external_key, last_seen, extra, observed_at)
  VALUES (NULL,$1,'VeloCloud',$2,'VeloCloud Edge',$3,'VeloCloud SD-WAN edge',$4,$5,$6,'velocloud',$7,now(),$8,now())
  ON CONFLICT (external_key) DO UPDATE SET
    hostname = CASE WHEN device.site_id IS NULL THEN EXCLUDED.hostname ELSE device.hostname END,
    family = EXCLUDED.family, version = EXCLUDED.version, model = EXCLUDED.model, serial = EXCLUDED.serial, ip = EXCLUDED.ip,
    last_seen = now(), observed_at = now(), extra = EXCLUDED.extra
  RETURNING id`;

// Edges that disappear from the orchestrator are kept (last_seen stops moving). Nothing is deleted.
export async function saveEdges(pool, profile, edges) {
  let saved = 0;
  for (const e of edges) {
    const faces = e.interfaces ?? [];
    const best = faces.find((f) => f.role === "LAN_MGMT") ?? faces.find((f) => f.role === "WAN/ROUTED") ?? faces[0];
    const extra = JSON.stringify({ profile: profile.name, state: e.state, activation: e.activation, service_state: e.service_state,
      build: e.build, last_contact: e.last_contact, ha_state: e.ha_state, is_hub: e.is_hub, description: e.description, address_error: e.address_error });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      let id;
      const name = e.name || `edge-${e.id}`;
      for (const host of [name, `${name} (${e.id})`]) { // two edges can share a name
        await client.query("SAVEPOINT s");
        try {
          id = (await client.query(UPSERT, [host, e.family, e.version, e.model, e.serial, best?.ip ?? "", `velocloud:${profile.id}:${e.id}`, extra])).rows[0].id;
          await client.query("RELEASE s");
          break;
        } catch (error) {
          await client.query("ROLLBACK TO s");
          if (error.code !== "23505") throw error;
        }
      }
      if (id && !e.address_error) { // keep the old addresses when this read failed
        await client.query("DELETE FROM device_address WHERE device_id=$1", [id]);
        for (const f of faces)
          await client.query(`INSERT INTO device_address (device_id, interface, role, addressing, ip, netmask, gateway, segment, overlay, wan_name, profile)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [id, f.interface, f.role, f.type, f.ip, f.netmask, f.gateway, f.segment, f.overlay, f.wan_name, f.profile]);
      }
      await client.query("COMMIT");
      if (id) saved++;
    } catch (error) {
      await client.query("ROLLBACK");
      console.error(`Edge ${e.id} not saved: ${error.message}`);
    } finally {
      client.release();
    }
  }
  return saved;
}

const UPSERT_MIST = `INSERT INTO device (site_id, hostname, vendor, family, os, version, category, model, serial, ip, source, external_key, last_seen, extra, observed_at)
  VALUES (NULL,$1,'Juniper',$2,$3,$4,$5,$6,$7,$8,'mist',$9,now(),$10,now())
  ON CONFLICT (external_key) DO UPDATE SET
    hostname = CASE WHEN device.site_id IS NULL THEN EXCLUDED.hostname ELSE device.hostname END,
    family = EXCLUDED.family, os = EXCLUDED.os, version = EXCLUDED.version, model = EXCLUDED.model, serial = EXCLUDED.serial, ip = EXCLUDED.ip,
    last_seen = now(), observed_at = now(), extra = EXCLUDED.extra
  RETURNING id`;

// Mist APs, switches and gateways. A virtual chassis is ONE logical device with several physical members (device_member).
export async function saveMist(pool, profile, devices) {
  let saved = 0;
  for (const d of devices) {
    if (!d.key) continue;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      let id;
      const name = d.name || `mist-${d.key}`;
      const extra = JSON.stringify({ profile: profile.name, state: d.status, last_contact: d.last_seen, site_id: d.site_id, mac: d.mac, is_vc: d.is_vc, ...d.extra });
      const os = d.type === "ap" ? "Mist AP firmware" : "Junos";
      for (const host of [name, `${name} (${d.mac || d.key})`]) {
        await client.query("SAVEPOINT s");
        try {
          id = (await client.query(UPSERT_MIST, [host, d.type, os, d.version, d.category, d.model, d.serial, d.ip, `mist:${profile.id}:${d.key}`, extra])).rows[0].id;
          await client.query("RELEASE s");
          break;
        } catch (error) {
          await client.query("ROLLBACK TO s");
          if (error.code !== "23505") throw error;
        }
      }
      if (id && d.members?.length) {
        await client.query("DELETE FROM device_member WHERE device_id=$1", [id]);
        for (const m of d.members)
          await client.query(`INSERT INTO device_member (device_id, position, serial, mac, model, role, state, version, extra) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
            ON CONFLICT DO NOTHING`, [id, Number.isInteger(m.position) ? m.position : null, m.serial, m.mac, m.model, m.role, m.state, m.version, JSON.stringify(m.extra ?? {})]);
      }
      await client.query("COMMIT");
      if (id) saved++;
    } catch (error) {
      await client.query("ROLLBACK");
      console.error(`Mist device ${d.key} not saved: ${error.message}`);
    } finally {
      client.release();
    }
  }
  return saved;
}

export async function fetchProfile(pool, profile) {
  let status = "ok", message = "", count = 0;
  try {
    log(profile, `starting (${profile.kind}): ${profile.url} as ${profile.kind === "mist" ? "org " + profile.username : profile.username}`);
    const edges = await runPython(profile, decrypt(profile.password_enc));
    log(profile, "saving to PostgreSQL ...");
    if (profile.kind === "mist") {
      count = await saveMist(pool, profile, edges);
      const vc = edges.filter((d) => d.is_vc).length;
      message = `${edges.length} devices read, ${count} saved.${vc ? ` ${vc} are virtual chassis with several physical members.` : ""}`;
    } else {
      count = await saveEdges(pool, profile, edges);
      const noAddress = edges.filter((e) => e.address_error).length;
      message = `${edges.length} edges read, ${count} saved.${noAddress ? ` ${noAddress} had no address data (the account may lack profile access).` : ""}`;
    }
  } catch (error) {
    status = "error";
    message = error.message.slice(0, 300);
    log(profile, `FAILED: ${message}`);
  }
  log(profile, `finished: ${status}. ${message} Next run in ${profile.interval_min} min.`);
  await pool.query(`UPDATE fetch_profile SET running=false, last_run=now(), last_status=$2, last_message=$3,
    edge_count = CASE WHEN $2='ok' THEN $4 ELSE edge_count END, next_run = now() + make_interval(mins => interval_min) WHERE id=$1`, [profile.id, status, message, count]);
  await pool.query("INSERT INTO audit_log (actor, action, detail) VALUES ('worker','fetch.run',$1)", [`${profile.name}: ${status}, ${count} edges`]);
}

export async function runDueProfiles(pool) {
  await pool.query("UPDATE fetch_profile SET running=false WHERE running AND last_run IS DISTINCT FROM NULL AND last_run < now() - interval '40 minutes'");
  await pool.query("UPDATE fetch_profile SET running=false WHERE running AND created_at < now() - interval '40 minutes' AND last_run IS NULL");
  for (;;) {
    const claimed = (await pool.query(`UPDATE fetch_profile SET running=true WHERE id = (SELECT id FROM fetch_profile
      WHERE enabled AND NOT running AND next_run <= now() ORDER BY next_run LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows[0];
    if (!claimed) return;
    await fetchProfile(pool, claimed);
  }
}
