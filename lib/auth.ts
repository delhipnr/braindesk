import "server-only";
import { betterAuth } from "better-auth";
import { username } from "better-auth/plugins";
import { verify } from "@node-rs/argon2";
import { db } from "./db";
import { hashPassword } from "./accounts.mjs";

const baseURL = process.env.APP_URL ?? "http://127.0.0.1:3400";

function create() {
  return betterAuth({
    baseURL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: db(),
    trustedOrigins: [baseURL, baseURL.replace("127.0.0.1", "localhost")],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      password: { hash: hashPassword, verify: ({ hash, password }) => verify(hash, password) },
    },
    user: { additionalFields: { role: { type: "string", input: false } } },
    session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 },
    rateLimit: { enabled: false }, // per-username limit lives in the auth route
    plugins: [username()],
  });
}

let instance: ReturnType<typeof create> | undefined;
export const auth = () => (instance ??= create());
