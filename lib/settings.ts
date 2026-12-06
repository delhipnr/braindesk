import "server-only";
import { readFile } from "node:fs/promises";
import { db } from "./db";

// The uploaded logo (saved in the database) wins; assets/logo.png is the optional fallback.
export async function getLogo(): Promise<string> {
  const row = (await db().query("SELECT value FROM app_setting WHERE key='logo'")).rows[0];
  if (row) return row.value;
  const file = await readFile("assets/logo.png").catch(() => null);
  return file ? `data:image/png;base64,${file.toString("base64")}` : "";
}
