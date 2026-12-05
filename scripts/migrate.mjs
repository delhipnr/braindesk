// Creates the database if it is missing, then applies new db/migrations/*.sql once each.
// Never drops or resets anything.
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");

const name = decodeURIComponent(new URL(url).pathname.slice(1));
const adminUrl = new URL(url);
adminUrl.pathname = "/postgres";

async function withClient(connectionString, work) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

await withClient(adminUrl.href, async (db) => {
  const found = await db.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (found.rowCount) return;
  await db.query(`CREATE DATABASE ${db.escapeIdentifier(name)}`);
  console.log(`Created database ${name}`);
});

await withClient(url, async (db) => {
  await db.query("SELECT pg_advisory_lock(hashtext('braindesk_migrate'))");
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  const dir = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(file)) continue;
    await db.query("BEGIN");
    try {
      await db.query(await readFile(new URL(file, dir), "utf8"));
      await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
    console.log(`Applied ${file}`);
  }
  console.log("Migrations up to date");
});
