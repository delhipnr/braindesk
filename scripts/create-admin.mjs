// First administrator, from this machine only. The password is typed hidden and never printed.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";
import { checkAccount, insertAccount } from "../lib/accounts.mjs";

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) { if (!hidden) process.stdout.write(chunk); done(); },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });
const ask = (q) => new Promise((resolve) => rl.question(q, resolve));
async function secret(q) {
  process.stdout.write(q);
  hidden = true;
  const value = await ask("");
  hidden = false;
  process.stdout.write("\n");
  return value;
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const existing = await client.query(`SELECT 1 FROM "user" WHERE role = 'administrator' LIMIT 1`);
  if (existing.rowCount) throw new Error("An administrator already exists. Add users from the Users page.");
  const account = {
    role: "administrator",
    username: await ask("Username: "),
    name: await ask("Full name: "),
    email: await ask("Email: "),
    password: await secret("Password (12+ characters, hidden): "),
  };
  if ((await secret("Repeat password: ")) !== account.password) throw new Error("Passwords do not match.");
  const problem = checkAccount(account);
  if (problem) throw new Error(problem);
  await client.query("BEGIN");
  await insertAccount(client, account);
  await client.query("INSERT INTO audit_log (actor, action, detail) VALUES ('bootstrap','user.create',$1)", [account.username]);
  await client.query("COMMIT");
  console.log(`Administrator ${account.username} created.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
  rl.close();
}
