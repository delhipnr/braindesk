// Shared by the admin API and scripts/create-admin.mjs.
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2"; // Argon2id by default

export const hashPassword = (password) => hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });

export function checkAccount({ username, name, email, password }) {
  if (!/^[a-zA-Z0-9_.]{3,30}$/.test(username ?? "")) return "Username: 3-30 letters, numbers, _ or .";
  if (!name?.trim()) return "Name is required";
  if (!/^[^\s@]+@[^\s@]+$/.test(email ?? "")) return "A valid email is required";
  if (!password || password.length < 12 || password.length > 128) return "Password: 12-128 characters";
  return null;
}

// client must be a single connection inside a transaction.
export async function insertAccount(client, { username, name, email, password, role }) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO "user" (id, name, email, username, "displayUsername", role, "emailVerified") VALUES ($1,$2,$3,$4,$5,$6,true)`,
    [id, name.trim(), email.toLowerCase(), username.toLowerCase(), username, role],
  );
  await client.query(
    `INSERT INTO account (id, "userId", "accountId", "providerId", password) VALUES ($1,$2,$2,'credential',$3)`,
    [randomUUID(), id, await hashPassword(password)],
  );
  return id;
}
