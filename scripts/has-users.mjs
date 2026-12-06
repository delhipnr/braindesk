// Prints which privileged roles already exist (used by install.ps1).
import pg from "pg";
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
console.log((await client.query(`SELECT DISTINCT role FROM "user" WHERE role IN ('root','administrator')`)).rows.map((r) => r.role).join(","));
await client.end();
