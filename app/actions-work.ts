"use server";

import { db } from "@/lib/db";
import { back, guard, num, siteScope, text } from "@/lib/guard";
import { visibleItems } from "@/lib/work";

const KINDS = ["observation", "task", "process_gap", "damage"];
const log = (id: number, actor: string, note: string) =>
  db().query("INSERT INTO work_history (item_id, actor, note) VALUES ($1,$2,$3)", [id, actor, note]);

export async function capture(form: FormData) {
  const user = await guard("work.write");
  const title = text(form, "title");
  const parent = num(form, "parent");
  if (!title) back("/work", "Write one line first.");
  const items = await visibleItems(user);
  const from = items.find((i) => i.id === parent);
  const site = num(form, "site") ?? from?.site_id ?? null;
  const device = num(form, "device") ?? from?.device_id ?? null;
  if (site && !(await siteScope(user)).has(site)) back("/work", "That site is outside your scope.");
  const deviceSite = device ? (await db().query("SELECT site_id FROM device WHERE id=$1", [device])).rows[0]?.site_id : null;
  if (device && (!(await siteScope(user)).has(deviceSite) || (site && site !== deviceSite))) back("/work", "That device is not at that site.");
  const kind = KINDS.includes(text(form, "kind")) ? text(form, "kind") : "observation";
  const row = (await db().query(`INSERT INTO work_item (title, kind, site_id, device_id, parent_id, source, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [title, kind, site ?? deviceSite, device, from?.id ?? null, from ? "follow-up" : "capture", user.username])).rows[0];
  await log(row.id, user.username, from ? `Created as follow-up of #${from.id}` : "Captured");
  if (from) await log(from.id, user.username, `Follow-up #${row.id} linked`);
  back(`/work/${row.id}`, "Saved.");
}

async function editable(form: FormData) {
  const user = await guard("work.write");
  const item = (await visibleItems(user)).find((i) => i.id === num(form, "id"));
  if (!item) back("/work", "Item not found.");
  return { user, item: item! };
}

export async function updateItem(form: FormData) {
  const { user, item } = await editable(form);
  const kind = KINDS.includes(text(form, "kind")) ? text(form, "kind") : item.kind;
  const owner = text(form, "owner") || null;
  const next = text(form, "next_action") || null;
  const impact = text(form, "impact") || null;
  const dueText = text(form, "due_at");
  const due = dueText && !Number.isNaN(Date.parse(dueText)) ? new Date(dueText) : null;
  const custom = { ...item.custom };
  for (const f of (await db().query("SELECT key FROM custom_field WHERE NOT hidden")).rows) {
    if (form.has(`custom.${f.key}`)) custom[f.key] = text(form, `custom.${f.key}`);
  }
  await db().query(`UPDATE work_item SET kind=$2, owner_id=$3, next_action=$4, due_at=$5, impact=$6, custom=$7 WHERE id=$1`,
    [item.id, kind, owner, next, due, impact, custom]);
  const ownerName = owner ? (await db().query(`SELECT name FROM "user" WHERE id=$1`, [owner])).rows[0]?.name : "Unassigned";
  await log(item.id, user.username, `Updated: ${kind}, owner ${ownerName}, next "${next ?? ""}", due ${due?.toLocaleString() ?? "none"}${impact ? `, impact "${impact}"` : ""}`);
  back(`/work/${item.id}`, "Saved.");
}

export async function addEvidence(form: FormData) {
  const { user, item } = await editable(form);
  const note = text(form, "note", 2000);
  if (note) {
    await db().query("INSERT INTO work_evidence (item_id, note, added_by) VALUES ($1,$2,$3)", [item.id, note, user.username]);
    await log(item.id, user.username, "Evidence added");
  }
  back(`/work/${item.id}`, "Saved.");
}

export async function resolveItem(form: FormData) {
  const { user, item } = await editable(form);
  const resolution = text(form, "resolution");
  if (!resolution) back(`/work/${item.id}`, "Say what resolved it.");
  await db().query(`UPDATE work_item SET status='resolved', resolution=$2, resolved_by=$3, resolved_at=now() WHERE id=$1 AND status='open'`,
    [item.id, resolution, user.username]);
  await log(item.id, user.username, `Resolved: ${resolution}`);
  back(`/work/${item.id}`, "Resolved.");
}
