import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";

// One random token per remembered account. Only hashes are stored. Used for greeting only.
const COOKIE = "bd_device";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function deviceTokens(): Promise<string[]> {
  return ((await cookies()).get(COOKIE)?.value ?? "").split(".").filter(Boolean).slice(0, 5);
}

export async function saveDeviceTokens(tokens: string[]) {
  (await cookies()).set(COOKIE, tokens.slice(0, 5).join("."), {
    httpOnly: true, sameSite: "strict", path: "/api", maxAge: tokens.length ? 60 * 60 * 24 * 180 : 0,
  });
}
