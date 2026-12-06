"use server";

import { audit } from "@/lib/access";
import { db } from "@/lib/db";
import { back, guard, num, text } from "@/lib/guard";
import { encrypt } from "@/lib/secret.mjs";

const PAGE = "/admin/orchestrators";

// Only https, or http on this computer (for testing). The orchestrator host is chosen by an administrator, never by a page.
function cleanUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    const local = ["localhost", "127.0.0.1"].includes(u.hostname);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
    return u.origin;
  } catch { return null; }
}

export async function saveProfile(form: FormData) {
  const user = await guard("integrations.manage");
  const id = num(form, "id");
  const name = text(form, "name", 60), username = text(form, "username", 200), url = cleanUrl(text(form, "url", 200));
  const password = String(form.get("password") ?? "");
  const every = Math.max(5, Math.min(1440, Number(form.get("interval")) || 30));
  const kind = form.get("kind") === "mist" ? "mist" : "velocloud";
  const sec = Number(form.get("telemetry_sec")) || 0; // 0 = off, otherwise at least 5 seconds
  const limit = Math.max(1, Math.min(100, Number(form.get("telemetry_limit")) || 10));
  const watch = text(form, "watch", 500);
  const settings = JSON.stringify({ verify_tls: form.get("verify_tls") === "1", ca_cert: text(form, "ca_cert", 300) });
  if (sec !== 0 && sec < 5) back(PAGE, "Telemetry every N seconds needs at least 5 (or 0 to switch it off).");
  if (!name || !username || !url) back(PAGE, "Give a name, a username (for Mist: the organization id) and an https:// address (like https://vco.example.net or https://api.mist.com).");
  if (!id && !password) back(PAGE, "Enter the password for the new profile.");
  try {
    if (id) {
      await db().query(`UPDATE fetch_profile SET name=$2, url=$3, username=$4, interval_min=$5, next_run=now(),
        password_enc = CASE WHEN $6 = '' THEN password_enc ELSE $6 END, kind=$7, telemetry_sec=$8, telemetry_limit=$9, watch=$10, settings=$11 WHERE id=$1`,
        [id, name, url, username, every, password ? encrypt(password) : "", kind, sec, limit, watch, settings]);
    } else {
      await db().query(`INSERT INTO fetch_profile (name, url, username, password_enc, interval_min, created_by, kind, telemetry_sec, telemetry_limit, watch, settings)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [name, url, username, encrypt(password), every, user.username, kind, sec, limit, watch, settings]);
    }
  } catch (error) {
    if ((error as { code?: string }).code === "23505") back(PAGE, "A profile with that name already exists.");
    throw error;
  }
  await audit(user.username, id ? "fetch.profile.update" : "fetch.profile.add", name); // never the password
  back(PAGE, id ? "Profile saved. Fetching again now." : "Profile added. The first fetch starts within a few seconds.");
}

export async function fetchNow(form: FormData) {
  const user = await guard("integrations.manage");
  await db().query("UPDATE fetch_profile SET next_run=now(), enabled=true WHERE id=$1", [num(form, "id")]);
  await audit(user.username, "fetch.now", String(num(form, "id")));
  back(PAGE, "Fetch queued. Results appear in a minute or two.");
}

export async function toggleProfile(form: FormData) {
  const user = await guard("integrations.manage");
  const enabled = form.get("enabled") === "1";
  await db().query("UPDATE fetch_profile SET enabled=$2, next_run=now() WHERE id=$1", [num(form, "id"), enabled]);
  await audit(user.username, enabled ? "fetch.enable" : "fetch.disable", String(num(form, "id")));
  back(PAGE, enabled ? "Profile enabled." : "Profile paused. Discovered edges stay in inventory.");
}
