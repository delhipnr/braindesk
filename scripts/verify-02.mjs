// Section 02 check in Edge against a separate database, braindesk_test. Run after a build.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import pg from "pg";
import { insertAccount } from "../lib/accounts.mjs";

const BASE = "http://127.0.0.1:3402";
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.pathname = "/braindesk_test";
const env = { ...process.env, DATABASE_URL: dbUrl.href, APP_URL: BASE };
execFileSync(process.execPath, ["scripts/migrate.mjs"], { env, stdio: "inherit" });

const id = Date.now().toString(36);
const password = randomBytes(18).toString("base64url");
const admin = `admin_${id}`, viewer = `viewer_${id}`;
const db = new pg.Client({ connectionString: dbUrl.href });
await db.connect();
await insertAccount(db, { username: admin, name: "Asha Admin", email: `${admin}@example.test`, password, role: "administrator" });

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3402"], { env, stdio: "ignore" });
const browser = await chromium.launch({ channel: "msedge" });
const post = (context, path, data) => context.request.post(BASE + path, { data, headers: { Origin: BASE } });

async function signIn(page, username, remember) {
  await page.goto(BASE);
  await page.fill("#username", username);
  await page.fill("#password", password);
  if (remember) await page.check('input[name="remember"]');
  await page.click('button[type="submit"]');
  await page.getByRole("button", { name: "Sign out" }).waitFor();
}
async function signOut(page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.locator("#username").waitFor();
}
async function greeting(page, username) {
  await page.goto(BASE);
  await page.fill("#username", username);
  const reply = page.waitForResponse((r) => r.url().endsWith("/api/greeting"));
  await page.focus("#password");
  return (await (await reply).json()).greeting;
}

try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const personal = await browser.newContext();
  const page = await personal.newPage();
  await signIn(page, admin, true);
  const cookies = await personal.cookies([BASE + "/api/me"]);
  assert(cookies.length >= 2 && cookies.every((c) => c.httpOnly), "cookies must be HttpOnly");
  await page.goto(BASE + "/admin/users");
  await page.fill('input[name="username"]', viewer);
  await page.fill('input[name="name"]', "Ravi Reader");
  await page.fill('input[name="email"]', `${viewer}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.selectOption('select[name="role"]', "readonly");
  await page.getByRole("button", { name: "Add user" }).click();
  await page.getByText("User created.").waitFor();
  const stored = await db.query(`SELECT a.password FROM account a JOIN "user" u ON u.id = a."userId" WHERE u.username = $1`, [viewer]);
  assert(stored.rows[0].password.startsWith("$argon2id$"));
  await signOut(page);
  console.log("PASS admin sign in, create read-only user, Argon2id, HttpOnly, logout");

  assert.deepEqual(await greeting(page, admin), { name: "Asha Admin", role: "administrator" });
  await page.getByText("You are an Administrator").waitFor();
  assert.equal((await personal.request.get(BASE + "/api/me")).status(), 401);
  assert.equal(await greeting(page, viewer), null);
  await greeting(page, admin);
  await page.getByRole("button", { name: "Forget this device" }).click();
  await page.getByText("no longer remembers").waitFor();
  assert.equal(await greeting(page, admin), null);
  console.log("PASS remembered greeting grants no access; forget works");

  const still = await browser.newContext({ reducedMotion: "reduce" });
  const calm = await still.newPage();
  await calm.goto(BASE);
  await calm.fill("#username", admin);
  await calm.press("#username", "Enter");
  await calm.keyboard.type(password);
  await calm.keyboard.press("Enter");
  await calm.getByRole("button", { name: "Sign out" }).waitFor();
  console.log("PASS keyboard-only sign-in with reduced motion");

  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  assert.equal(await greeting(other, admin), null);
  assert.equal(await greeting(other, "nobody_here"), null);
  await signIn(other, viewer, false);
  await other.getByText("You are a Read Only user").waitFor();
  console.log("PASS new browser: no greeting before sign-in");

  assert.equal((await fresh.request.get(BASE + "/api/admin/users")).status(), 403);
  const attempt = { username: `x_${id}`, name: "X", email: `x_${id}@example.test`, password, role: "administrator" };
  assert.equal((await post(fresh, "/api/admin/users", attempt)).status(), 403);
  assert.equal((await fresh.request.patch(BASE + "/api/admin/users", { data: { id: "x", role: "administrator" }, headers: { Origin: BASE } })).status(), 403);
  await other.goto(BASE + "/admin/users");
  await other.getByText("Your role does not allow that.").waitFor();
  await signOut(other);
  assert.equal((await fresh.request.get(BASE + "/api/admin/users")).status(), 401);
  console.log("PASS read-only refused (403); signed out refused (401)");

  assert.equal((await post(fresh, "/api/auth/sign-up/email", {})).status(), 404);
  assert.equal((await post(fresh, "/api/auth/is-username-available", { username: admin })).status(), 404);
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await post(fresh, "/api/auth/sign-in/username", { username: `bad_${id}`, password: "wrong-password-123" })).status());
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429]);
  console.log("PASS no sign-up or username lookup; sixth wrong attempt is 429");
} finally {
  await db.query("DELETE FROM login_throttle");
  await browser.close();
  await db.end();
  server.kill();
}
