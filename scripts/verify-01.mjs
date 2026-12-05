// Section 01 check in real Microsoft Edge. Needs both servers: 3400 (normal) and 3401 (-DbFailureTest).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

await mkdir("verify-output", { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const text = (id) => page.getByTestId(id).innerText();
const settled = () => page.waitForFunction(() => document.querySelector('[data-testid="Database"]')?.textContent !== "Checking");

async function checkShell() {
  for (const selector of [".navbar", ".topbar", ".sidebar", ".statusbar", "form.login"]) {
    assert(await page.locator(selector).isVisible(), `${selector} not visible`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 0, "page scrolls sideways");
}

async function run(url, expected, name) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await settled();
  assert.equal(await text("Backend"), "Healthy");
  assert.equal(await text("Database"), expected);
  assert.equal(await text("Viewport"), "1280 × 800");
  await checkShell();
  await page.screenshot({ path: `verify-output/${name}-wide.png` });
  await page.setViewportSize({ width: 420, height: 800 });
  await page.waitForFunction(() => document.querySelector('[data-testid="Viewport"]')?.textContent === "420 × 800");
  await checkShell();
  await page.screenshot({ path: `verify-output/${name}-narrow.png` });
  const health = await (await fetch(`${url}/api/health`)).text();
  assert(!/postgres|password|localhost|127\.0\.0\.1|ECONN/i.test(health), "health response leaks detail");
  const values = {};
  for (const id of ["Browser", "Platform", "Language", "Timezone", "Last check"]) values[id] = await text(id);
  console.log(`PASS ${name}: database ${expected}`, values, health);
}

try {
  await run("http://127.0.0.1:3400", "Healthy", "normal");
  await run("http://127.0.0.1:3401", "Unavailable", "db-failure");
  // Backend lost after the page loaded: status must turn Unavailable on the next check.
  await page.goto("http://127.0.0.1:3400");
  await settled();
  await page.route("**/api/health", (route) => route.abort());
  await page.waitForFunction(() => document.querySelector('[data-testid="Backend"]')?.textContent === "Unavailable", null, { timeout: 30000 });
  console.log("PASS backend unreachable shows Unavailable");
} finally {
  await browser.close();
}
