"use server";

import { audit } from "@/lib/access";
import { db } from "@/lib/db";
import { back, guard } from "@/lib/guard";

const PAGE = "/admin/settings";
const MAX = 600 * 1024;
const TYPES: [string, number[]][] = [["image/png", [0x89, 0x50, 0x4e, 0x47]], ["image/jpeg", [0xff, 0xd8, 0xff]], ["image/webp", [0x52, 0x49, 0x46, 0x46]]];

export async function uploadLogo(form: FormData) {
  const user = await guard("settings.manage");
  const file = form.get("logo");
  if (!(file instanceof File) || !file.size) return back(PAGE, "Choose a logo file first.");
  if (file.size > MAX) back(PAGE, "Logo must be 600 KB or smaller.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = TYPES.find(([, magic]) => magic.every((b, i) => bytes[i] === b))?.[0]; // content decides, not the name
  if (!type) back(PAGE, "Use a PNG, JPG or WebP logo.");
  await db().query(`INSERT INTO app_setting (key, value, updated_by) VALUES ('logo',$1,$2)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`,
    [`data:${type};base64,${bytes.toString("base64")}`, user.username]);
  await audit(user.username, "settings.logo", "uploaded");
  back(PAGE, "Logo saved. It now prints on every site diagram.");
}

export async function removeLogo() {
  const user = await guard("settings.manage");
  await db().query("DELETE FROM app_setting WHERE key='logo'");
  await audit(user.username, "settings.logo", "removed");
  back(PAGE, "Logo removed.");
}
