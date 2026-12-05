"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/access";
import { db } from "@/lib/db";
import { CATEGORIES } from "@/lib/inventory";
import { back, guard, num, siteScope, text } from "@/lib/guard";
import { evaluateMilestones, importObservations, refreshDiscoveryTasks } from "@/lib/rules.mjs";

const PARENT: Record<string, string | null> = { organization: null, region: "organization", country: "region", site: "country" };
const unique = (e: unknown) => (e as { code?: string }).code === "23505";

export async function addNode(form: FormData) {
  const user = await guard("sites.manage");
  const type = text(form, "type"), name = text(form, "name", 100), parent = num(form, "parent");
  const found = parent ? (await db().query("SELECT type FROM node WHERE id=$1", [parent])).rows[0]?.type : null;
  if (!name || !(type in PARENT) || found !== PARENT[type]) back("/sites", `A ${type} needs a ${PARENT[type] ?? "blank"} parent and a name.`);
  try {
    await db().query("INSERT INTO node (type, parent_id, name, code, city, state) VALUES ($1,$2,$3,$4,$5,$6)",
      [type, parent, name, text(form, "code", 30) || null, text(form, "city", 60) || null, text(form, "state", 60) || null]);
  } catch (e) {
    if (!unique(e)) throw e;
    back("/sites", "That name or code already exists.");
  }
  await audit(user.username, "site.add", `${type} ${name}`);
  back(parent ? `/sites?node=${parent}` : "/sites", "Added.");
}

const CHILD: Record<string, string> = { organization: "region", region: "country", country: "site" };

// Left-panel "+": the child type follows from the parent. Returns an error message, or "".
export async function quickAdd(form: FormData): Promise<string> {
  const user = await guard("sites.manage");
  const name = text(form, "name", 100), parent = num(form, "id");
  const type = parent ? CHILD[(await db().query("SELECT type FROM node WHERE id=$1", [parent])).rows[0]?.type] : "organization";
  if (!name || !type) return "Enter a name.";
  try {
    await db().query("INSERT INTO node (type, parent_id, name) VALUES ($1,$2,$3)", [type, parent, name]);
  } catch (e) {
    if (!unique(e)) throw e;
    return "That name already exists.";
  }
  await audit(user.username, "site.add", `${type} ${name}`);
  revalidatePath("/", "layout");
  return "";
}

export async function renameNode(form: FormData): Promise<string> {
  const user = await guard("sites.manage");
  const name = text(form, "name", 100), id = num(form, "id");
  if (!name || !id) return "Enter a name.";
  try {
    await db().query("UPDATE node SET name=$2 WHERE id=$1", [id, name]);
  } catch (e) {
    if (!unique(e)) throw e;
    return "That name already exists.";
  }
  await audit(user.username, "site.rename", `${id} ${name}`);
  revalidatePath("/", "layout");
  return "";
}

async function mySite(id: number | null) {
  const user = await guard("work.write");
  if (!id || !(await siteScope(user)).has(id)) back("/sites", "Choose a site you can use.");
  return { user, id: id as number };
}

export async function saveAddress(form: FormData) {
  const { user, id } = await mySite(num(form, "site"));
  try {
    await db().query("UPDATE node SET address=$2, city=$3, state=$4, code=$5 WHERE id=$1",
      [id, text(form, "address") || null, text(form, "city", 60) || null, text(form, "state", 60) || null, text(form, "code", 30) || null]);
  } catch (e) {
    if (!unique(e)) throw e;
    back(`/sites?node=${id}`, "That site code is already used.");
  }
  await audit(user.username, "site.address", `site ${id}`);
  back(`/sites?node=${id}`, "Site details saved.");
}

export async function saveDiagram(siteId: number, data: unknown, updatedOn: string): Promise<string> {
  const { user, id } = await mySite(Number(siteId) || null);
  const json = JSON.stringify(data);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedOn) || json.length > 500_000) return "Check the date; the diagram may also be too large.";
  await db().query(`INSERT INTO site_diagram (site_id, data, updated_on, saved_by) VALUES ($1,$2,$3,$4)
    ON CONFLICT (site_id) DO UPDATE SET data=$2, updated_on=$3, saved_by=$4, saved_at=now()`, [id, json, updatedOn, user.username]);
  await audit(user.username, "diagram.save", `site ${id} dated ${updatedOn}`);
  return "Saved.";
}

// Add an inventory item, or (with id) move one between a site and the discovered profile.
export async function saveDevice(form: FormData) {
  const user = await guard("work.write");
  const allowed = await siteScope(user);
  const id = num(form, "id"), site = num(form, "site");
  if (site && !allowed.has(site)) back("/inventory", "That site is outside your scope.");
  try {
    if (id) {
      const old = (await db().query("SELECT site_id FROM device WHERE id=$1", [id])).rows[0];
      if (!old || (old.site_id && !allowed.has(old.site_id))) back("/inventory", "That item is outside your scope.");
      await db().query("UPDATE device SET site_id=$2 WHERE id=$1", [id, site]);
    } else {
      const f = ["hostname", "category", "vendor", "family", "model", "os", "version", "serial", "ip"].map((k) => text(form, k, 200));
      if (!f[0] || !CATEGORIES.includes(f[1])) back("/inventory", "Name and type are required.");
      await db().query(`INSERT INTO device (site_id, hostname, category, vendor, family, model, os, version, serial, ip)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [site, ...f]);
    }
  } catch (e) {
    if (!unique(e)) throw e;
    back("/inventory", "That name already exists there.");
  }
  await audit(user.username, id ? "inventory.move" : "inventory.add", id ? `device ${id} to site ${site}` : text(form, "hostname", 200));
  back("/inventory", "Saved.");
}

export async function addRelease(form: FormData) {
  const user = await guard("lifecycle.manage");
  // Vendor strings are stored exactly as typed.
  const key = ["vendor", "family", "os", "version"].map((k) => String(form.get(k) ?? ""));
  if (key.some((v) => !v.trim() || v.length > 200)) back("/admin/lifecycle", "Vendor, family, OS and version are required.");
  const dates = ["end_engineering", "end_support", "end_life"].map((k) => text(form, k) || null);
  await db().query(`INSERT INTO release (vendor, family, os, version, end_engineering, end_support, end_life, source, verified)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (vendor, family, os, version) DO UPDATE
    SET end_engineering=$5, end_support=$6, end_life=$7, source=$8, verified=$9`,
    [...key, ...dates, text(form, "source") || null, text(form, "verified") || null]);
  await audit(user.username, "release.save", `${key.join(" ")} ${dates.join("/")}`);
  await evaluateMilestones(db());
  await refreshDiscoveryTasks(db());
  back("/admin/lifecycle", "Release saved.");
}

export async function addPolicy(form: FormData) {
  const user = await guard("lifecycle.manage");
  const id = num(form, "release"), status = text(form, "status"), effective = text(form, "effective");
  if (!id || !effective || !["recommended", "approved", "test", "retired"].includes(status)) back("/admin/lifecycle", "Choose release, status and date.");
  await db().query("INSERT INTO policy (release_id, status, effective, actor) VALUES ($1,$2,$3,$4)", [id, status, effective, user.username]);
  await audit(user.username, "policy.add", `release ${id} ${status} from ${effective}`);
  await evaluateMilestones(db());
  back("/admin/lifecycle", "Policy recorded.");
}

export async function addPilot(form: FormData) {
  const user = await guard("lifecycle.manage");
  const id = num(form, "release"), site = num(form, "site"), device = num(form, "device");
  if (!id || !!site === !!device) back("/admin/lifecycle", "Choose a release and either a site or a device.");
  await db().query("INSERT INTO pilot (release_id, site_id, device_id) VALUES ($1,$2,$3)", [id, site, device]);
  await audit(user.username, "pilot.add", `release ${id} ${site ? `site ${site}` : `device ${device}`}`);
  back("/admin/lifecycle", "Pilot assigned.");
}

export async function importJson(form: FormData) {
  const user = await guard("work.write");
  const allowed = await siteScope(user);
  const client = await db().connect();
  let message: string;
  try {
    await client.query("BEGIN");
    const count = await importObservations(client, JSON.parse(String(form.get("json"))), (id: number) => allowed.has(id));
    await client.query("COMMIT");
    message = `Imported ${count} observations.`;
  } catch (error) {
    await client.query("ROLLBACK");
    message = `Nothing imported. ${error instanceof SyntaxError ? "Invalid JSON." : (error as Error).message}`;
  } finally {
    client.release();
  }
  await audit(user.username, "discovery.import", message);
  back("/discovery", message);
}
