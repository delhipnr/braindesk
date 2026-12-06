// Sections 04-11 through the UI in Edge, on a new database with labelled SAMPLE data. Run after a build.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import pg from "pg";
import { insertAccount } from "../lib/accounts.mjs";
import { startMock } from "./mock-orchestrator.mjs";

const BASE = "http://127.0.0.1:3402";
const id = Date.now().toString(36);
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.pathname = `/braindesk_walk_${id}`;
const mail = `verify-output/mail-${id}`;
await mkdir(mail, { recursive: true });
const env = { ...process.env, DATABASE_URL: dbUrl.href, APP_URL: BASE, MAIL_DIR: mail, SMTP_URL: "", BD_NOW: "2027-03-09T06:00:00Z" };
const node = (args, extra = {}) => execFileSync(process.execPath, args, { env: { ...env, ...extra } }).toString();
node(["scripts/migrate.mjs"]);
const db = new pg.Client({ connectionString: dbUrl.href });
await db.connect();
const password = () => randomBytes(18).toString("base64url");
const adminPw = password();
await insertAccount(db, { username: "sample_admin", name: "SAMPLE Admin", email: "admin@sample.test", password: adminPw, role: "administrator" });
const workerOnce = () => new Promise((resolve, reject) => execFile(process.execPath, ["scripts/worker.mjs", "--once"], { env }, (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(out)))); // async: the mock orchestrator lives in this process
const one = async (sql, args) => Object.values((await db.query(sql, args)).rows[0])[0];

let server;
async function startServer(extra = {}) {
  if (server) { server.kill(); await new Promise((r) => server.once("exit", r)); }
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3402"], { env: { ...env, ...extra }, stdio: "ignore" });
  for (let i = 0; i < 80; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("server did not start");
}

const browser = await chromium.launch({ channel: "msedge" });
const open = async () => { const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); p.setDefaultTimeout(12000); return p; };
const see = (page, t) => page.getByText(t).first().waitFor();
const click = (page, name) => page.getByRole("button", { name, exact: true }).first().click();
const go = (page, path) => page.goto(BASE + path);
async function signIn(page, username, pw) {
  await page.context().clearCookies();
  await go(page, "/");
  await page.fill("#username", username);
  await page.fill("#password", pw);
  await click(page, "Sign in");
}
async function lastLink() {
  const files = (await readdir(mail)).sort();
  return (await readFile(`${mail}/${files.at(-1)}`, "utf8")).match(/http\S+/)[0];
}
async function choosePassword(page, link, pw) {
  await page.goto(link);
  await page.getByLabel("New password").fill(pw);
  await page.getByLabel("Repeat password").fill(pw);
  await click(page, "Save password");
}
async function request(page, name, email) {
  await go(page, "/request-access");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Team").fill("SAMPLE NOC");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Reason").fill("SAMPLE shift work");
  await page.getByLabel("Requested level").selectOption("standard");
  await click(page, "Send request");
  await see(page, "Request received");
}
async function approve(page, name, username) {
  const card = page.locator("article", { hasText: name });
  await card.getByLabel("Username").fill(username);
  await card.getByLabel("Role").selectOption("standard");
  await card.getByRole("button", { name: "Approve" }).click();
}

try {
  await startServer();
  const admin = await open(), pub = await open(), user = await open();

  // 04
  await request(pub, "SAMPLE Nisha", "nisha@sample.test");
  await signIn(admin, "sample_admin", adminPw);
  await see(admin, "SAMPLE Admin");
  await admin.getByRole("link", { name: "Access request: SAMPLE Nisha" }).click();
  await see(admin, "asks for Standard User");
  const second = await admin.context().newPage();
  await go(second, "/admin/requests");
  await approve(admin, "SAMPLE Nisha", "nisha");
  await see(admin, "Activation link sent");
  await approve(second, "SAMPLE Nisha", "nisha2");
  await see(second, "already decided");
  assert.equal(await one(`SELECT count(*)::int FROM "user"`), 2);
  const activation = await lastLink();
  let userPw = password();
  await choosePassword(user, activation, userPw);
  await see(user, "Password saved");
  await choosePassword(user, activation, password());
  await see(user, "expired or already used");
  console.log("PASS 04 request, topbar, approve once, activate, reused, expired");

  await go(admin, "/admin/users");
  const temporary = password();
  await admin.getByLabel("Temporary password for nisha").fill(temporary);
  await admin.locator("tr", { hasText: "nisha" }).getByRole("button", { name: "Reset" }).click();
  await see(admin, "Password reset.");
  await signIn(user, "nisha", temporary);
  await see(user, "Choose your own now");
  assert.equal((await user.request.get(BASE + "/api/me")).status(), 401);
  userPw = password();
  await user.getByLabel("New password").fill(userPw);
  await user.getByLabel("Repeat password").fill(userPw);
  await click(user, "Save password");
  await see(user, "Password saved");
  await request(pub, "SAMPLE Omar", "omar@sample.test");
  await startServer({ SMTP_URL: "smtp://127.0.0.1:1" });
  await go(admin, "/admin/requests");
  await approve(admin, "SAMPLE Omar", "omar");
  await see(admin, "delivery failed");
  await startServer();
  await go(admin, "/admin/requests");
  await admin.locator("article", { hasText: "SAMPLE Omar" }).getByRole("button", { name: "Resend activation" }).click();
  await see(admin, "Activation link sent");
  console.log("PASS 04 forced reset, failed delivery then retry");

  // 06 (sites first, so capture and import have somewhere to go)
  async function addNode(type, parent, name, code = "", city = "") {
    await go(admin, "/sites");
    const form = admin.locator("form", { has: admin.locator('select[name="parent"]') });
    await form.locator('select[name="type"]').selectOption(type);
    const parentId = parent ? await one("SELECT id FROM node WHERE name=$1", [parent]) : "";
    await form.locator('select[name="parent"]').selectOption(String(parentId));
    await form.getByLabel("Name").fill(name);
    await form.getByLabel("Code").fill(code);
    await form.getByLabel("City").fill(city);
    await form.getByRole("button", { name: "Add" }).click();
    await see(admin, "Added.");
  }
  const nodeId = (name) => one("SELECT id FROM node WHERE name=$1", [name]);
  await addNode("organization", null, "SAMPLE Org");
  await addNode("region", "SAMPLE Org", "Asia");
  await addNode("country", "Asia", "India");
  await addNode("site", "India", "Delhi One", "DEL1", "Delhi");
  await addNode("site", "India", "Delhi Two", "DEL2", "Delhi");
  await addNode("site", "India", "Mumbai One", "BOM1", "Mumbai");
  await addNode("region", "SAMPLE Org", "Europe");
  await addNode("country", "Europe", "UK");
  await addNode("site", "UK", "London One", "LON1", "London");
  const rows = () => admin.locator("table tbody tr").count();
  await go(admin, `/sites?node=${await nodeId("SAMPLE Org")}`);
  assert.equal(await rows(), 4);
  await go(admin, `/sites?node=${await nodeId("India")}`);
  assert.equal(await rows(), 3);
  await go(admin, `/sites?node=${await nodeId("India")}&city=Delhi`);
  assert.equal(await rows(), 2);
  console.log("PASS 06 org 4, India 3, Delhi 2");

  // 05
  await signIn(user, "nisha", userPw);
  await see(user, "SAMPLE Nisha");
  await go(user, "/work");
  await user.getByLabel("Quick Capture").fill("Delhi switch rebooted twice during shift");
  await click(user, "Capture");
  await see(user, "Saved.");
  await go(user, "/work?tab=followup");
  await see(user, "No next action");
  await user.getByRole("link", { name: /Delhi switch rebooted/ }).click();
  await user.getByLabel("Type").selectOption("task");
  await user.getByLabel("Next action").fill("Check power events");
  await user.getByLabel("Owner").selectOption({ label: "SAMPLE Nisha" });
  await user.getByLabel("Due").fill("2027-03-08T10:00");
  await click(user, "Save");
  await see(user, "Saved.");
  const parentUrl = user.url().split("?")[0];
  await user.getByLabel("Follow-up task").fill("SAMPLE follow-up: order spare PSU");
  await click(user, "Link follow-up");
  await see(user, "Saved.");
  await user.goto(parentUrl);
  await user.reload();
  await see(user, "SAMPLE follow-up: order spare PSU");
  assert.equal(await user.getByLabel("Next action").inputValue(), "Check power events");
  console.log("PASS 05 capture, follow-up view, assign, due, linked after refresh");

  // 11 + 08B: import an unknown version
  const obs = (device, site, version, family = "Switch", vendor = "SampleVendor") =>
    ({ device, site, vendor, family, os: "SampleOS", version, observed_at: "2027-03-01T10:00:00Z" });
  async function importRows(list) {
    await go(admin, "/discovery");
    await admin.locator("#json").fill(JSON.stringify(list));
    await click(admin, "Import");
    await see(admin, `Imported ${list.length} observations`);
  }
  await importRows([obs("del-sw-01", "DEL1", "R-A")]);
  assert.equal(await one("SELECT count(*)::int FROM work_item WHERE title='Register discovered OS SampleVendor Switch R-A'"), 1);

  // 07
  async function release(version, eoe, family = "Switch", vendor = "SampleVendor") {
    await go(admin, "/admin/lifecycle");
    const form = admin.locator("form", { has: admin.locator('input[name="version"]') });
    const values = { vendor, family, os: "SampleOS", version, end_engineering: eoe, end_support: "2031-01-01", end_life: "2032-01-01", source: "SAMPLE notice", verified: "2027-03-01" };
    for (const [k, v] of Object.entries(values)) await form.locator(`input[name="${k}"]`).fill(v);
    await click(admin, "Save release");
    await see(admin, "Release saved");
  }
  const releaseId = (version, family = "Switch", vendor = "SampleVendor") => one("SELECT id FROM release WHERE version=$1 AND family=$2 AND vendor=$3", [version, family, vendor]);
  async function policy(rid, status, effective) {
    await go(admin, "/admin/lifecycle");
    const form = admin.locator("form", { has: admin.locator('select[name="status"]') });
    await form.getByLabel("Release").selectOption(String(rid));
    await form.getByLabel("Status").selectOption(status);
    await form.getByLabel("Effective").fill(effective);
    await click(admin, "Record decision");
    await see(admin, "Policy recorded");
  }
  async function pilot(rid, site) {
    await go(admin, "/admin/lifecycle");
    const form = admin.locator("form", { has: admin.locator('select[name="device"]') });
    await form.getByLabel("Release").selectOption(String(rid));
    await form.getByLabel("Pilot site").selectOption(String(await nodeId(site)));
    await click(admin, "Assign pilot");
    await see(admin, "Pilot assigned");
  }
  await release("R-A", "2027-03-10");
  await release("R-B", "2030-01-01");
  await release("R-C", "2030-01-01");
  await release("R-A", "2030-01-01", "Router");
  await policy(await releaseId("R-A"), "recommended", "2026-01-01");
  await policy(await releaseId("R-B"), "test", "2026-01-01");
  await pilot(await releaseId("R-B"), "Delhi One");
  await importRows([obs("del-sw-02", "DEL1", "R-B"), obs("bom-sw-01", "BOM1", "R-B")]);
  await go(admin, `/sites?node=${await nodeId("Delhi One")}&tab=lifecycle&metric=pilot`);
  await see(admin, "Test release, authorized pilot");
  assert.equal(await admin.getByTestId("mismatch").innerText(), "Policy Mismatch: 0 of 1 sites · 0%");
  await go(admin, `/sites?node=${await nodeId("Mumbai One")}&tab=lifecycle&metric=mismatch`);
  await see(admin, "Test release outside pilot scope");
  await policy(await releaseId("R-B"), "recommended", "2027-04-01");
  const statusOn = async (date) => {
    await go(admin, `/admin/lifecycle?on=${date}`);
    return admin.locator("tbody tr", { hasText: "Switch" }).evaluateAll((trs) => trs.map((t) => `${t.cells[3].innerText}=${t.cells[4].innerText}`));
  };
  assert.deepEqual(await statusOn("2027-03-31"), ["R-A=Recommended Standard", "R-B=Test/Pilot", "R-C=Not reviewed"]);
  assert.deepEqual(await statusOn("2027-04-01"), ["R-A=Approved Alternative", "R-B=Recommended Standard", "R-C=Not reviewed"]);
  await see(admin, "2026-01-01: Test/Pilot");
  console.log("PASS 07 pilot Delhi / mismatch Mumbai, dated promotion with history");

  // 08A
  const reviews = () => one("SELECT count(*)::int FROM work_item WHERE source='lifecycle'");
  await workerOnce();
  assert.equal(await reviews(), 0);
  const twenty = Array.from({ length: 20 }, (_, i) => obs(`unk-${i}`, i % 2 ? "DEL2" : "LON1", "9.9-unknown"));
  await importRows(twenty);
  await importRows(twenty);
  await importRows([{ ...twenty[0], version: "0.1-older", observed_at: "2027-01-01T00:00:00Z" }]);
  assert.equal(await one("SELECT count(*)::int FROM work_item WHERE title LIKE '%9.9-unknown'"), 1);
  assert.equal(await one("SELECT count(*)::int FROM work_device d JOIN work_item w ON w.id=d.item_id WHERE w.title LIKE '%9.9-unknown'"), 20);
  assert.equal(await one("SELECT version FROM device WHERE hostname='unk-0'"), "9.9-unknown");
  assert.equal(await one("SELECT count(*)::int FROM device_observation o JOIN device d ON d.id=o.device_id WHERE d.hostname='unk-0'"), 2);

  // Restart app and worker with the clock past the milestone.
  env.BD_NOW = "2027-03-11T06:00:00Z";
  await startServer();
  const worker = spawn(process.execPath, ["scripts/worker.mjs"], { env, stdio: "ignore" });
  for (let i = 0; i < 50 && !(await reviews()); i++) await new Promise((r) => setTimeout(r, 200));
  worker.kill();
  await workerOnce();
  assert.equal(await reviews(), 1);
  console.log("PASS 08 no task Mar 9, one after restart Mar 11; 20 devices twice = one task; out-of-order kept");

  await go(admin, "/work?tab=unassigned");
  await admin.getByRole("link", { name: /Review replacement standard for SampleVendor Switch R-A/ }).click();
  await see(admin, "Affected: 1 devices, 1 sites");
  await go(admin, `/sites?node=${await nodeId("India")}&tab=lifecycle&metric=outdated`);
  await see(admin, "Past end of engineering 2027-03-10");
  await go(admin, "/work?tab=unassigned");
  await admin.getByRole("link", { name: /Review replacement standard/ }).click();
  await admin.getByLabel("Next action").fill("SAMPLE: pick replacement standard");
  await click(admin, "Save");
  await see(admin, "Saved.");

  // 09
  await addNode("organization", null, "SAMPLE Manifest Org");
  await addNode("region", "SAMPLE Manifest Org", "M Region");
  await addNode("country", "M Region", "M Country");
  for (const s of ["A", "B", "C", "D", "E"]) await addNode("site", "M Country", `Site ${s}`, `M${s}`, s);
  for (const v of ["OK", "OLD", "PIL", "UNAPP"]) await release(v, "2030-01-01", "Fix", "FixVendor");
  const fix = (v) => releaseId(v, "Fix", "FixVendor");
  await policy(await fix("OK"), "recommended", "2026-01-01");
  await policy(await fix("OLD"), "retired", "2026-01-01");
  await policy(await fix("PIL"), "test", "2026-01-01");
  await pilot(await fix("PIL"), "Site B");
  const f = (device, site, v) => obs(device, site, v, "Fix", "FixVendor");
  await importRows([f("a1", "MA", "OLD"), f("a2", "MA", "OLD"), f("b1", "MB", "OLD"), f("b2", "MB", "PIL"), f("c1", "MC", "OK"), f("e1", "ME", "UNAPP")]);
  await go(admin, `/sites?node=${await nodeId("SAMPLE Manifest Org")}&tab=lifecycle`);
  const metric = async (k) => (await admin.getByTestId(k).innerText()).split(": ")[1];
  assert.equal(await metric("outdated"), "2 of 5 sites · 40%");
  assert.equal(await metric("pilot"), "1 of 5 sites · 20%");
  assert.equal(await metric("unknown"), "1 of 5 sites · 20%");
  assert.equal(await metric("compliant"), "1 of 5 sites · 20%");
  assert.equal(await metric("coverage"), "4 of 5 sites · 80%");
  await admin.getByTestId("mismatch").click();
  await admin.locator("td", { hasText: "Site E" }).first().waitFor();
  await go(admin, `/sites?node=${await nodeId("Site C")}&tab=lifecycle`);
  assert.equal(await metric("outdated"), "0 of 1 sites · 0%");
  console.log("PASS 09 counts, drill-down, scope recalculation");

  // 10
  await go(admin, "/views");
  assert((await admin.getByLabel("Prompt for Claude").inputValue()).includes("Current view"));
  async function change(json) {
    await admin.getByLabel("Claude's change").fill(JSON.stringify(json));
    await click(admin, "Preview");
  }
  const base = { layout: "table", columns: ["title", "owner", "next_action"], groupBy: null, sort: null, highlight: [],
    filters: [{ field: "status", op: "eq", value: "open" }, { field: "source", op: "in", value: ["lifecycle", "discovery"] }] };
  await change({ name: "x", definition: { ...base, columns: ["password"] } });
  await see(admin, 'Unknown field "password"');
  await change({ name: "SAMPLE gaps", definition: base });
  await click(admin, "Apply and save");
  await see(admin, "View saved");
  const titles = async () => (await admin.getByTestId("result").getByRole("link").allInnerTexts()).sort();
  const before = await titles();
  assert(before.length >= 2);
  const grouped = { ...base, groupBy: "site", highlight: [{ field: "overdue", op: "eq", value: "yes" }, { field: "owner", op: "empty" }] };
  await change({ name: "SAMPLE gaps", definition: grouped });
  await see(admin, "Preview: SAMPLE gaps");
  assert.deepEqual(await titles(), before);
  await click(admin, "Apply and save");
  await see(admin, "View saved");
  await see(admin, "site: Delhi One");
  assert.deepEqual(await titles(), before);
  await click(admin, "Restore previous definition");
  await see(admin, "Restored the definition from version 1");
  assert.deepEqual(await titles(), before);
  assert.equal(await admin.getByText("site: Delhi One").count(), 0);
  await go(admin, "/views?layout=board");
  await admin.getByTestId("result").waitFor();
  await admin.screenshot({ path: "verify-output/board.png" });
  console.log("PASS 10 invalid refused; preview, save, restore keep the same tasks");

  // Server-side scope and roles
  await go(admin, "/admin/users");
  await admin.getByLabel("Scope for nisha").selectOption(String(await nodeId("India")));
  await see(admin, "Site scope saved");
  await signIn(user, "nisha", userPw);
  await see(user, "SAMPLE Nisha");
  await go(user, "/sites");
  assert.equal(await user.locator("table tbody tr").count(), 3);
  await go(user, `/sites?node=${await nodeId("London One")}`);
  await see(user, "No sites in this scope");
  await go(user, "/admin/lifecycle");
  await see(user, "Your role does not allow that");

  await startServer();
  await signIn(admin, "sample_admin", adminPw);
  await see(admin, "SAMPLE Admin");
  await go(admin, "/views");
  await see(admin, "SAMPLE gaps");
  assert.equal(await reviews(), 1);
  console.log("PASS 11 walkthrough; scope enforced; data survives restart");
  console.log(`Sample database: braindesk_walk_${id}`);

  // 12: sidebar add/rename, inventory, address, diagram
  await signIn(admin, "sample_admin", adminPw);
  await see(admin, "SAMPLE Admin");
  await go(admin, "/sites");
  const side = admin.locator(".sidebar");
  const add = async (button, field, value) => {
    await side.getByRole("button", { name: button, exact: true }).click();
    await side.getByLabel(field, { exact: true }).fill(value);
    await side.getByLabel(field, { exact: true }).press("Enter");
    await side.getByRole("link", { name: value, exact: true }).waitFor();
  };
  await add("Add organization", "New organization", "Q Org");
  await add("Add region under Q Org", "New region", "Q Region");
  await add("Add country under Q Region", "New country", "Q Country");
  await add("Add site under Q Country", "New site", "Q Site");
  await side.getByRole("button", { name: "Rename Q Site" }).click();
  await side.getByLabel("New name").fill("Q Site 2");
  await side.getByLabel("New name").press("Enter");
  await side.getByRole("link", { name: "Q Site 2" }).click();
  await admin.getByLabel("Address").fill("SAMPLE 1 Test Road");
  await click(admin, "Save address");
  await see(admin, "Site details saved");
  const site = await one("SELECT id FROM node WHERE name='Q Site 2'");
  await go(admin, "/inventory");
  const form = admin.getByRole("form", { name: "Add inventory" });
  await form.getByLabel("Name / hostname").fill("q-ups-1");
  await click(admin, "Add item");
  await see(admin, "Saved.");
  assert.equal(await one("SELECT site_id FROM device WHERE hostname='q-ups-1'"), null);
  await admin.getByLabel("Site for q-ups-1").selectOption(String(site));
  await admin.locator("tr", { hasText: "q-ups-1" }).getByRole("button", { name: "Move" }).click();
  await admin.waitForLoadState("networkidle");
  await go(admin, `/sites?node=${site}`);
  await admin.getByLabel("From site inventory").selectOption("q-ups-1");
  await click(admin, "Add shape");
  await click(admin, "Connect");
  const shapes = admin.locator("svg.diagram [data-node]");
  await shapes.nth(0).click();
  await shapes.nth(1).click();
  for (const kind of ["Virtual chassis", "Cisco switch", "Juniper switch", "Printer", "MPLS", "Internet / Cloud", "Firewall", "Cisco router", "Wireless AP", "PC", "IP phone", "Server", "VeloCloud SD-WAN edge"]) {
    await admin.getByLabel("Shape").selectOption(kind);
    await click(admin, "Add shape");
  }
  assert.equal(await shapes.count(), 15);
  await click(admin, "Undo");
  assert.equal(await shapes.count(), 14);
  await admin.locator("body").press("Control+y");
  assert.equal(await shapes.count(), 15);
  const vc = admin.locator('svg.diagram [data-node="Virtual chassis"]');
  await vc.click();
  const attach = async (cmd, text) => {
    await admin.getByLabel("Command").selectOption(cmd);
    await admin.getByLabel("Paste output for Virtual chassis").fill(text);
    await click(admin, "Attach output");
  };
  await attach("show virtual-chassis", `Virtual Chassis ID: 0000.1111.2222
Member ID  Status   Serial No    Model         prio  Role      Mode  ID Interface
0 (FPC 0)  Prsnt    SAMPLE000001 ex4300-48t    129   Master*   N     1  vcp-255/1/0
1 (FPC 1)  NotPrsnt SAMPLE000002 ex4300-48t    128   Backup    N     0  vcp-255/1/0`);
  await attach("show virtual-chassis vc-port", `fpc0:
Interface   Type          Trunk  Status   Speed   Neighbor
or PIC/Port         ID                    (mbps)  ID  Interface
1/0         Configured    -1     Up       40000   1   vcp-255/1/0
1/1         Configured    -1     Down     40000`);
  await shapes.nth(0).hover();
  await vc.hover();
  const card = admin.getByRole("tooltip");
  await card.getByText("Member 1 · Backup").waitFor();
  await card.getByText("1 up, 1 not up").waitFor();
  await admin.screenshot({ path: "verify-output/hover.png" });
  // 13: model photo, link direction, live home
  await admin.getByLabel("Last updated").fill("2026-11-30");
  await click(admin, "Save diagram");
  await see(admin, "Saved.");
  await admin.reload();
  await see(admin, "Last updated: 2026-11-30");
  assert.equal(await one("SELECT jsonb_array_length(data->'links') FROM site_diagram WHERE site_id=$1", [site]), 1);
  await admin.screenshot({ path: "verify-output/diagram.png", fullPage: false });
  await admin.locator("svg.diagram").screenshot({ path: "verify-output/diagram-svg.png" });
  const [file] = await Promise.all([admin.waitForEvent("download"), click(admin, "Download PNG")]);
  assert.match(file.suggestedFilename(), /diagram-site-/);
  const lines = await db.query("SELECT data->'links'->0->>'dir' AS dir FROM site_diagram WHERE site_id=$1", [site]);
  assert.ok(["south", "east", "west"].includes(lines.rows[0].dir));
  await go(admin, "/models");
  const photo = admin.getByRole("form", { name: "Photo for Juniper EX3400" });
  await photo.locator("input[type=file]").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpmIQAAAABJRU5ErkJggg==", "base64") });
  await photo.getByRole("button", { name: "Upload photo" }).click();
  await see(admin, "Saved.");
  await go(admin, `/sites?node=${site}`);
  await admin.getByLabel("Shape").selectOption("Juniper switch");
  await click(admin, "Add shape");
  await admin.getByLabel("Which model?").selectOption({ label: "Juniper EX3400 (photo)" });
  assert.equal(await admin.locator('svg.diagram [data-node="Juniper switch"] image').count(), 1);
  await go(admin, "/");
  await see(admin, "Live · updated");
  await admin.screenshot({ path: "verify-output/home.png" });
  // 14 root, logo upload, orchestrator profile, repeated fetch into inventory, export
  const rootPw = password();
  await insertAccount(db, { username: "sample_root", name: "SAMPLE Root", email: "root@sample.test", password: rootPw, role: "root" });
  await go(admin, "/admin/users");
  assert.equal(await admin.locator('form.inline select[name="role"] option[value="administrator"]').count(), 0, "an Administrator must not be able to add Administrators");
  const rootPage = await open();
  await signIn(rootPage, "sample_root", rootPw);
  await see(rootPage, "SAMPLE Root · Root");
  await go(rootPage, "/admin/users");
  const adminPw2 = password();
  await rootPage.getByLabel("Username", { exact: true }).fill("sample_admin2");
  await rootPage.getByLabel("Name", { exact: true }).fill("SAMPLE Admin Two");
  await rootPage.getByLabel("Email", { exact: true }).fill("admin2@sample.test");
  await rootPage.getByLabel("Password", { exact: true }).fill(adminPw2);
  await rootPage.locator('form.inline select[name="role"]').selectOption("administrator");
  await click(rootPage, "Add user");
  await see(rootPage, "User created.");
  assert.equal(await one("SELECT role FROM \"user\" WHERE username='sample_admin2'"), "administrator");
  const denied = await admin.evaluate(async () => (await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "sneaky_admin", name: "x", email: "s@sample.test", password: "a-long-password-1", role: "administrator" }) })).status);
  assert.equal(denied, 403);

  await go(admin, "/admin/settings");
  await admin.locator('input[name="logo"]').setInputFiles({ name: "any-company.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpmIQAAAABJRU5ErkJggg==", "base64") });
  await click(admin, "Upload logo");
  await see(admin, "Logo saved");
  assert.match(await one("SELECT value FROM app_setting WHERE key='logo'"), /^data:image\/png;base64,/);
  await admin.locator('input[name="logo"]').setInputFiles({ name: "evil.png", mimeType: "image/png", buffer: Buffer.from("not an image at all") });
  await click(admin, "Upload logo");
  await see(admin, "Use a PNG, JPG or WebP logo");

  const orchUser = "sample_ro_user", orchPw = password();
  const mock = await startMock({ username: orchUser, password: orchPw });
  await go(admin, "/admin/orchestrators");
  const orchForm = admin.getByRole("form", { name: "Add orchestrator profile" });
  await orchForm.getByLabel("Profile name").fill("SAMPLE orchestrator");
  await orchForm.getByLabel("Orchestrator address").fill(mock.url);
  await orchForm.getByLabel("Username").fill(orchUser);
  await orchForm.getByLabel("Password").fill(orchPw);
  await click(admin, "Add profile");
  await see(admin, "Profile added");
  await admin.screenshot({ path: "verify-output/orchestrators.png" });
  assert.ok(!(await one("SELECT password_enc FROM fetch_profile")).includes(orchPw), "password must be stored encrypted");
  await workerOnce(); // the same code the running worker uses
  assert.equal(await one("SELECT count(*)::int FROM device WHERE source='velocloud' AND site_id IS NULL"), 3);
  assert.equal(await one("SELECT count(DISTINCT hostname)::int FROM device WHERE source='velocloud'"), 3, "same-name edges must both be kept");
  assert.ok((await one("SELECT count(*)::int FROM device_address")) >= 6);
  assert.equal(await one("SELECT last_status FROM fetch_profile"), "ok");
  assert.match(await one("SELECT last_message FROM fetch_profile"), /3 edges read, 3 saved/);
  mock.state.version = "6.5.0.1"; // the orchestrator changes; the next fetch must update, not duplicate
  await db.query("UPDATE fetch_profile SET next_run=now()");
  await workerOnce();
  assert.equal(await one("SELECT count(*)::int FROM device WHERE source='velocloud'"), 3);
  assert.equal(await one("SELECT count(*)::int FROM device WHERE source='velocloud' AND version='6.5.0.1'"), 3);
  assert.equal(await one("SELECT count(*)::int FROM device_address WHERE device_id=(SELECT id FROM device WHERE serial='SAMPLE0003')"), 0);
  await go(admin, "/inventory?site=none");
  await see(admin, "SAMPLE-NY-02");
  await see(admin, "Discovered edge");
  await admin.getByText("addresses").first().click();
  await see(admin, "203.0.113.11");
  await admin.screenshot({ path: "verify-output/inventory-discovered.png" });
  const bad = await startMock({ username: orchUser, password: "different-password" });
  await db.query("UPDATE fetch_profile SET url=$1, next_run=now()", [bad.url]);
  await workerOnce();
  assert.equal(await one("SELECT last_status FROM fetch_profile"), "error");
  assert.ok(!(await one("SELECT last_message FROM fetch_profile")).includes(orchPw));
  assert.equal(await one("SELECT count(*)::int FROM device WHERE source='velocloud'"), 3, "a failed fetch must not remove records");
  bad.stop(); mock.stop();

  await go(admin, "/admin/settings");
  const [json] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "Download everything (JSON)" }).click()]);
  const exported = await readFile(await json.path(), "utf8");
  assert.ok(!exported.includes(orchPw) && !exported.includes("password_enc") && !exported.includes(adminPw));
  const tables = JSON.parse(exported).tables;
  assert.ok(tables.device.some((d) => d.hostname === "SAMPLE-NY-02") && tables.node && !tables.account && !tables.session);
  const [csvFile] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "Download inventory (CSV)" }).click()]);
  assert.match(await readFile(await csvFile.path(), "utf8"), /SAMPLE-SG-01/);
  console.log("PASS 14 root adds administrators, logo upload, orchestrator fetch into inventory, export");
  console.log("PASS 13 link direction, model photo, live home");
  console.log("PASS 12 sidebar add/rename, address, inventory, diagram, date, download");
} finally {
  await browser.close();
  await db.end();
  server?.kill();
}
