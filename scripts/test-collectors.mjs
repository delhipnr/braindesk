// Checks the VeloCloud telemetry stream, the Mist collector and virtual-chassis members against SAMPLE mock servers.
// Creates two temporary profiles (TEST-...) and removes them and their devices at the end. Run: npm run test:collectors
import pg from "pg";
import { startMock } from "./mock-orchestrator.mjs";
import { startMistMock } from "./mock-mist.mjs";
import { fetchProfile } from "../lib/orch.mjs";
import { createStreamer } from "../lib/stream.mjs";
import { encrypt } from "../lib/secret.mjs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const checks = [];
const ok = (name, pass, detail = "") => { checks.push(pass); console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? " - " + detail : ""}`); };
const vc = await startMock({ username: "u", password: "pw-secret" });
const mist = await startMistMock({ org: "org-1", token: "tok-secret" });
const ids = [];
try {
  for (const [name, kind, url, user, pass, extra] of [["TEST-vc", "velocloud", vc.url, "u", "pw-secret", { sec: 5 }], ["TEST-mist", "mist", mist.url, "org-1", "tok-secret", { sec: 5 }]]) {
    ids.push((await pool.query(`INSERT INTO fetch_profile (name,url,username,password_enc,created_by,kind,telemetry_sec,telemetry_limit,settings) VALUES ($1,$2,$3,$4,'test',$5,$6,5,'{}') RETURNING id`,
      [name, url, user, encrypt(pass), kind, extra.sec])).rows[0].id);
  }
  for (const id of ids) await fetchProfile(pool, (await pool.query("SELECT * FROM fetch_profile WHERE id=$1", [id])).rows[0]);
  const profiles = (await pool.query("SELECT name,last_status,last_message FROM fetch_profile WHERE id = ANY($1)", [ids])).rows;
  ok("both fetches ok", profiles.every((p) => p.last_status === "ok"), profiles.map((p) => p.last_message).join(" | "));
  const chassis = (await pool.query(`SELECT d.id, count(m.*) AS n FROM device d LEFT JOIN device_member m ON m.device_id=d.id WHERE d.external_key LIKE $1 GROUP BY d.id, d.hostname ORDER BY d.hostname`, [`mist:${ids[1]}:%`])).rows;
  ok("mist: 3 devices", chassis.length === 3);
  ok("virtual chassis keeps 3 physical members", chassis.some((c) => Number(c.n) === 3), chassis.map((c) => c.n).join(","));
  const roles = (await pool.query("SELECT string_agg(role, ',' ORDER BY position) r FROM device_member WHERE device_id IN (SELECT id FROM device WHERE external_key LIKE $1) AND serial LIKE 'SAMPLEVC%'", [`mist:${ids[1]}:%`])).rows[0].r;
  ok("member roles", roles === "master,backup,linecard", roles);

  const streamer = createStreamer(pool);
  await streamer.tick();
  await new Promise((r) => setTimeout(r, 13_000));
  await streamer.tick();
  const kinds = async (like) => (await pool.query(`SELECT t.kind, count(*) n FROM telemetry t JOIN device d ON d.id=t.device_id WHERE d.external_key LIKE $1 GROUP BY 1 ORDER BY 1`, [like])).rows.map((r) => `${r.kind}:${r.n}`).join(" ");
  const v = await kinds(`velocloud:${ids[0]}:%`), m = await kinds(`mist:${ids[1]}:%`);
  ok("velocloud telemetry kinds saved", /status/.test(v) && /links/.test(v) && /talkers/.test(v) && /apps/.test(v), v);
  const cpu = (await pool.query(`SELECT data->'metrics' m FROM telemetry t JOIN device d ON d.id=t.device_id WHERE d.external_key=$1 AND kind='status' ORDER BY ts DESC LIMIT 1`, [`velocloud:${ids[0]}:11`])).rows[0]?.m;
  ok("cpu metric picked", cpu && Number(cpu.cpuPct) > 12, JSON.stringify(cpu));
  const links = (await pool.query(`SELECT data->'metrics' m FROM telemetry t JOIN device d ON d.id=t.device_id WHERE d.external_key=$1 AND kind='links' ORDER BY ts DESC LIMIT 1`, [`velocloud:${ids[0]}:11`])).rows[0]?.m;
  ok("duplex/speed/errors picked from link data", links && Object.keys(links).some((k) => /duplex/i.test(k)) && Object.keys(links).some((k) => /speed/i.test(k)) && Object.keys(links).some((k) => /errors/i.test(k)), JSON.stringify(links));
  const talk = (await pool.query(`SELECT jsonb_array_length(data->'items') n FROM telemetry t JOIN device d ON d.id=t.device_id WHERE d.external_key=$1 AND kind='talkers' LIMIT 1`, [`velocloud:${ids[0]}:11`])).rows[0];
  ok("top talkers rows", talk?.n === 2, String(talk?.n));
  ok("refused edges produce an error row (privilege)", /status/.test(await kinds(`velocloud:${ids[0]}:13`)));
  ok("mist health + ports saved", /health/.test(m) && /ports/.test(m), m);
  const portRow = (await pool.query(`SELECT data->'metrics' m FROM telemetry t JOIN device d ON d.id=t.device_id WHERE d.external_key=$1 AND kind='ports' LIMIT 1`, [`mist:${ids[1]}:ac78d1000001`])).rows[0]?.m;
  ok("mist port errors total", portRow?.errors_total === 4 && portRow?.ports_up === 1, JSON.stringify(portRow));
  const snaps = (await pool.query("SELECT endpoint FROM api_snapshot WHERE profile_id = ANY($1)", [ids])).rows.map((r) => r.endpoint);
  ok("raw API snapshots kept", snaps.some((e) => e.includes("getEdgeStatusMetrics")) && snaps.some((e) => e.includes("stats/devices")), snaps.join(", "));
  const status = (await pool.query("SELECT telemetry_status FROM fetch_profile WHERE id=$1", [ids[0]])).rows[0].telemetry_status;
  ok("stream status visible", /Streaming/.test(status), status);
  streamer.stopAll();
} finally {
  await pool.query("DELETE FROM device WHERE external_key LIKE ANY($1)", [ids.flatMap((i) => [`velocloud:${i}:%`, `mist:${i}:%`])]);
  await pool.query("DELETE FROM fetch_profile WHERE id = ANY($1)", [ids]);
  vc.stop(); mist.stop();
  await new Promise((r) => setTimeout(r, 500));
  await pool.end();
}
console.log(checks.every(Boolean) ? "ALL PASS" : "SOME FAILED");
process.exit(checks.every(Boolean) ? 0 : 1);
