"use server";

import { audit } from "@/lib/access";
import { db } from "@/lib/db";
import { back, guard, num, text } from "@/lib/guard";

const MAX = 600 * 1024;
const TYPES: [string, number[]][] = [["image/png", [0x89, 0x50, 0x4e, 0x47]], ["image/jpeg", [0xff, 0xd8, 0xff]], ["image/webp", [0x52, 0x49, 0x46, 0x46]]];

// The file's first bytes decide the type, not its name.
async function photoOf(form: FormData): Promise<string | null> {
  const file = form.get("photo");
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > MAX) back("/models", "Photo must be 600 KB or smaller.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = TYPES.find(([, magic]) => magic.every((b, i) => bytes[i] === b))?.[0];
  if (!type) back("/models", "Use a PNG, JPG or WebP photo.");
  return `data:${type};base64,${bytes.toString("base64")}`;
}

export async function saveModel(form: FormData) {
  const user = await guard("work.write");
  const id = num(form, "id");
  const photo = await photoOf(form);
  if (id) {
    if (!photo) back("/models", "Choose a photo first.");
    await db().query("UPDATE device_model SET photo=$2 WHERE id=$1", [id, photo]);
    await audit(user.username, "model.photo", `model ${id}`);
  } else {
    const [vendor, family, model] = ["vendor", "family", "model"].map((k) => text(form, k, 80));
    if (!vendor || !model) back("/models", "Vendor and model are required.");
    const made = await db().query(`INSERT INTO device_model (vendor, family, model, photo) VALUES ($1,$2,$3,$4)
      ON CONFLICT (vendor, model) DO NOTHING`, [vendor, family, model, photo]);
    if (!made.rowCount) back("/models", "That model already exists.");
    await audit(user.username, "model.add", `${vendor} ${model}`);
  }
  back("/models", "Saved.");
}
