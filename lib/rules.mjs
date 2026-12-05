// Lifecycle and discovery rules, shared by the web app and the worker.
export const TZ = process.env.OPS_TIMEZONE || "Asia/Kolkata";
// BD_NOW is the controlled test clock.
export const now = () => (process.env.BD_NOW ? new Date(process.env.BD_NOW) : new Date());
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now());

export const scopeKey = (r) => JSON.stringify([r.vendor, r.family, r.os]);
export const releaseKey = (r) => JSON.stringify([r.vendor, r.family, r.os, r.version]);
export const label = (r) => `${r.vendor} ${r.family} ${r.os} ${r.version}`;

export async function loadCatalog(db) {
  const releases = (await db.query(`SELECT id, vendor, family, os, version, end_engineering::text, end_support::text,
    end_life::text, source, verified::text FROM release ORDER BY vendor, family, os, version`)).rows;
  const policies = (await db.query("SELECT id, release_id, status, effective::text, actor FROM policy ORDER BY effective, id")).rows;
  const pilots = (await db.query("SELECT release_id, site_id, device_id FROM pilot")).rows;
  return { releases, policies, pilots };
}

const latest = (catalog, releaseId, date) =>
  catalog.policies.filter((p) => p.release_id === releaseId && p.effective <= date).at(-1)?.status;

// One standard per scope: the newest "recommended" decision, while that release still holds it.
export function standardFor(catalog, scope, date) {
  const ids = new Set(catalog.releases.filter((r) => scopeKey(r) === scope).map((r) => r.id));
  const last = catalog.policies.filter((p) => ids.has(p.release_id) && p.status === "recommended" && p.effective <= date).at(-1);
  if (!last || latest(catalog, last.release_id, date) !== "recommended") return null;
  return catalog.releases.find((r) => r.id === last.release_id);
}

export function statusOf(catalog, release, date) {
  const status = latest(catalog, release.id, date);
  if (status !== "recommended") return status ?? "unreviewed";
  return standardFor(catalog, scopeKey(release), date)?.id === release.id ? "recommended" : "approved";
}

export const STATUS = { recommended: "Recommended Standard", approved: "Approved Alternative", test: "Test/Pilot", retired: "Retired", unreviewed: "Not reviewed" };
const CUTOFFS = { end_engineering: "end of engineering", end_support: "end of support", end_life: "end of life" };

export function assess(catalog, device, date = today()) {
  const release = catalog.releases.find((r) => releaseKey(r) === releaseKey(device));
  const standard = standardFor(catalog, scopeKey(device), date);
  const result = { outdated: false, mismatch: false, pilot: false, unknown: false, reasons: [],
    expected: standard ? standard.version : "No standard set" };
  if (!release) {
    result.unknown = true;
    result.reasons.push("Version is not in the lifecycle catalog");
    return result;
  }
  const status = statusOf(catalog, release, date);
  const missing = [...Object.keys(CUTOFFS), "source", "verified"].filter((k) => !release[k]);
  if (missing.length || !device.observed_at) {
    result.unknown = true;
    result.reasons.push(`Missing evidence: ${[...missing, ...(device.observed_at ? [] : ["observed time"])].join(", ").replaceAll("_", " ")}`);
  }
  if (status === "retired") { result.outdated = true; result.reasons.push("Release is retired"); }
  for (const [key, name] of Object.entries(CUTOFFS)) {
    if (release[key] && release[key] <= date) { result.outdated = true; result.reasons.push(`Past ${name} ${release[key]}`); }
  }
  const assigned = catalog.pilots.some((p) => p.release_id === release.id && (p.device_id === device.id || (p.site_id !== null && p.site_id === device.site_id)));
  if (status === "test") {
    result.pilot = true;
    result.reasons.push(assigned ? "Test release, authorized pilot" : "Test release outside pilot scope");
  }
  if (!(status === "recommended" || status === "approved" || (status === "test" && assigned))) {
    result.mismatch = true;
    result.reasons.push(`Policy status: ${STATUS[status]}`);
  }
  return result;
}

async function createOnce(db, key, title, source, note) {
  const made = await db.query(
    `INSERT INTO work_item (title, kind, source, event_key, next_action, created_by)
     VALUES ($1,'task',$2,$3,$4,'system') ON CONFLICT (event_key) DO NOTHING RETURNING id`,
    [title, source, key, note]);
  if (made.rowCount) await db.query("INSERT INTO work_history (item_id, actor, note) VALUES ($1,'system',$2)", [made.rows[0].id, `Created: ${note}`]);
  return made.rowCount;
}

// Rule A. Safe to run any number of times; past dates are caught up.
export async function evaluateMilestones(db) {
  const catalog = await loadCatalog(db);
  const date = today();
  let created = 0;
  for (const r of catalog.releases) {
    const milestone = r.end_engineering;
    if (!milestone || milestone > date) continue;
    if (standardFor(catalog, scopeKey(r), milestone)?.id !== r.id) continue;
    created += await createOnce(db, `eoe:${r.id}:${milestone}`,
      `Review replacement standard for ${r.vendor} ${r.family} ${r.version}`, "lifecycle",
      `End of engineering ${milestone}. Choose a replacement standard.`);
  }
  return created;
}

// Linked "register this version" tasks follow the catalog.
export async function refreshDiscoveryTasks(db) {
  const catalog = await loadCatalog(db);
  for (const r of catalog.releases) {
    const key = `os:${releaseKey(r)}`;
    const missing = ["end_engineering", "end_support", "end_life", "source"].filter((k) => !r[k]);
    const next = missing.length ? `Catalog entry added. Still missing: ${missing.join(", ").replaceAll("_", " ")}` : "Catalog entry complete. Decide policy and resolve.";
    const changed = await db.query(
      `UPDATE work_item SET next_action = $2 WHERE event_key = $1 AND status = 'open' AND next_action IS DISTINCT FROM $2 RETURNING id`, [key, next]);
    if (changed.rowCount) await db.query("INSERT INTO work_history (item_id, actor, note) VALUES ($1,'system',$2)", [changed.rows[0].id, next]);
  }
}

// Rule B. client is one connection inside a transaction; canUse(siteId) applies the importer's scope.
export async function importObservations(client, rows, canUse) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000) throw new Error("Provide a JSON array of 1-5000 observations");
  const catalog = await loadCatalog(client);
  const known = new Set(catalog.releases.map(releaseKey));
  await client.query("SELECT pg_advisory_xact_lock(hashtext('braindesk_import'))");
  for (const [index, row] of rows.entries()) {
    const fields = ["device", "vendor", "family", "os", "version", "observed_at"];
    const bad = fields.find((f) => typeof row?.[f] !== "string" || !row[f].trim() || row[f].length > 200);
    if (bad || Number.isNaN(Date.parse(row.observed_at))) throw new Error(`Row ${index + 1}: invalid ${bad ?? "observed_at"}`);
    let siteId = null; // no "site" in the row: discovered profile
    if (row.site) {
      const site = (await client.query(`SELECT id FROM node WHERE type='site' AND (lower(code)=lower($1) OR name=$1)`, [row.site])).rows;
      if (site.length !== 1 || !canUse(site[0].id)) throw new Error(`Row ${index + 1}: unknown or ambiguous site "${row.site}"`);
      siteId = site[0].id;
    }
    const values = [row.vendor, row.family, row.os, row.version, row.observed_at];
    await client.query(`INSERT INTO device (site_id, hostname, vendor, family, os, version, observed_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (site_id, hostname) DO UPDATE
      SET vendor=$3, family=$4, os=$5, version=$6, observed_at=$7
      WHERE device.observed_at IS NULL OR device.observed_at < $7`, [siteId, row.device, ...values]);
    const device = (await client.query("SELECT id FROM device WHERE site_id IS NOT DISTINCT FROM $1 AND hostname=$2", [siteId, row.device])).rows[0].id;
    await client.query(`INSERT INTO device_observation (device_id, vendor, family, os, version, observed_at)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [device, ...values]);
    if (known.has(releaseKey(row))) continue;
    const key = `os:${releaseKey(row)}`;
    await createOnce(client, key, `Register discovered OS ${row.vendor} ${row.family} ${row.version}`, "discovery",
      `Record end of engineering, support, life dates and a source for ${label(row)}`);
    await client.query(`INSERT INTO work_device (item_id, device_id) SELECT id, $2 FROM work_item WHERE event_key=$1 ON CONFLICT DO NOTHING`, [key, device]);
  }
  return rows.length;
}
