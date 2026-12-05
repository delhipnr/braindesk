import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import { db } from "./db";

export const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const base = () => process.env.APP_URL ?? "http://127.0.0.1:3400";
export const mailDir = () => process.env.MAIL_DIR ?? ".mail";

export async function newToken(userId: string, purpose: "activate" | "reset" | "recovery", minutes: number) {
  const token = randomBytes(32).toString("base64url");
  await db().query(`INSERT INTO auth_link (token_hash, user_id, purpose, expires_at)
    VALUES ($1,$2,$3, now() + make_interval(mins => $4))`, [sha(token), userId, purpose, minutes]);
  return token;
}

// Sends a fresh single-use link. SMTP_URL if set, otherwise the local inbox folder. Links are never logged.
export async function sendLink(userId: string, purpose: "activate" | "reset"): Promise<boolean> {
  const user = (await db().query(`SELECT email, username FROM "user" WHERE id=$1`, [userId])).rows[0];
  await db().query("UPDATE auth_link SET used_at = now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL", [userId, purpose]);
  const token = await newToken(userId, purpose, purpose === "activate" ? 60 * 48 : 30);
  const subject = purpose === "activate" ? "Activate your BrainDesk account" : "Reset your BrainDesk password";
  const body = `Username: ${user.username}\n${subject}:\n${base()}/reset?token=${token}\n`;
  let status = "sent";
  try {
    if (process.env.SMTP_URL) {
      await nodemailer.createTransport(process.env.SMTP_URL, { connectionTimeout: 4000 } as object)
        .sendMail({ from: process.env.MAIL_FROM ?? "braindesk@localhost", to: user.email, subject, text: body });
    } else {
      await mkdir(mailDir(), { recursive: true });
      await writeFile(`${mailDir()}/${Date.now()}-${randomBytes(3).toString("hex")}.txt`, `To: ${user.email}\n${body}`);
    }
  } catch {
    status = "failed";
  }
  await db().query("INSERT INTO mail_log (user_id, to_email, subject, status) VALUES ($1,$2,$3,$4)", [userId, user.email, subject, status]);
  return status === "sent";
}

export const mask = (email: string) => email.replace(/^(.).*(@.).*(\..+)$/, "$1***$2***$3");
