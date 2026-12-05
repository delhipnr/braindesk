"use server";

import { db } from "@/lib/db";
import { back, guard, num, text } from "@/lib/guard";
import { can } from "@/lib/roles";
import { parseChange, type Field } from "@/lib/views";

// Views are personal. Adding or hiding shared fields needs work.write.
export async function applyChange(form: FormData) {
  const user = await guard();
  const fields = (await db().query("SELECT * FROM custom_field")).rows as Field[];
  let change;
  try { change = parseChange(String(form.get("change")), fields); } catch (e) { back("/views", (e as Error).message); }
  const { name, definition, addFields } = change!;
  const fresh = addFields.filter((f) => !fields.some((e) => e.key === f.key));
  if (fresh.length && !can(user.role, "work.write")) back("/views", "Your role cannot add fields.");
  for (const f of fresh) await db().query("INSERT INTO custom_field (key, label, type, options) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [f.key, f.label, f.type, f.options]);
  const view = (await db().query(`INSERT INTO saved_view (owner_id, name) VALUES ($1,$2)
    ON CONFLICT (owner_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [user.id, name])).rows[0];
  await db().query(`INSERT INTO view_version (view_id, version, definition)
    SELECT $1, COALESCE(max(version),0)+1, $2 FROM view_version WHERE view_id=$1`, [view.id, definition]);
  back(`/views?view=${view.id}`, "View saved.");
}

// Restoring copies the previous definition forward; nothing is deleted.
export async function restore(form: FormData) {
  const user = await guard();
  const id = num(form, "view");
  const versions = (await db().query(`SELECT v.version, v.definition FROM view_version v JOIN saved_view s ON s.id=v.view_id
    WHERE s.id=$1 AND s.owner_id=$2 ORDER BY v.version DESC`, [id, user.id])).rows;
  const current = versions[0];
  const earlier = versions.find((v) => JSON.stringify(v.definition) !== JSON.stringify(current?.definition));
  if (!earlier) back(`/views?view=${id}`, "No earlier definition.");
  await db().query("INSERT INTO view_version (view_id, version, definition) VALUES ($1,$2,$3)", [id, current.version + 1, earlier!.definition]);
  back(`/views?view=${id}`, `Restored the definition from version ${earlier!.version}.`);
}

export async function saveField(form: FormData) {
  await guard("work.write");
  const key = text(form, "key", 31), label = text(form, "label", 60), type = text(form, "type");
  if (form.get("toggle")) await db().query("UPDATE custom_field SET hidden = NOT hidden WHERE key=$1", [key]);
  else {
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(key) || !label || !["text", "number", "date", "select"].includes(type)) back("/views", "Key: lower case letters, numbers, _.");
    await db().query("INSERT INTO custom_field (key, label, type, options) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
      [key, label, type, text(form, "options").split(",").map((o) => o.trim()).filter(Boolean)]);
  }
  back("/views", "Field saved. Hidden fields keep their values.");
}
