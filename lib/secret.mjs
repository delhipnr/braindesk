// Encrypts stored orchestrator passwords. The key comes from BETTER_AUTH_SECRET, so a copied database
// is useless without it (re-enter the passwords on a new machine).
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const key = () => {
  if (!process.env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set.");
  return Buffer.from(hkdfSync("sha256", process.env.BETTER_AUTH_SECRET, "braindesk", "profile-passwords", 32));
};

export function encrypt(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}

export function decrypt(stored) {
  const [iv, tag, body] = stored.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}
