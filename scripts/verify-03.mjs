// Section 03 check in Edge. Weather is simulated by intercepting Open-Meteo. Needs the app on 3400.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:3400";
await mkdir("verify-output", { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
const sent = [];
page.on("request", (r) => sent.push(r.url() + (r.postData() ?? "")));

// Refuse sign-in here so this check writes nothing to the real database.
await page.route("**/api/auth/sign-in/username", (route) => route.fulfill({ status: 401, json: {} }));
let weather = { weather_code: 63, is_day: 1 };
let offline = false;
await page.route("https://geocoding-api.open-meteo.com/**", (route) =>
  offline ? route.abort() : route.fulfill({ json: { results: [{ name: "Testville", latitude: 1, longitude: 2 }] } }));
await page.route("https://api.open-meteo.com/**", (route) =>
  offline ? route.abort() : route.fulfill({ json: { current: weather } }));

const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
const themed = (name) => page.waitForFunction((n) => document.documentElement.dataset.theme === n, name);
const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("name") || document.activeElement.type);
const animations = () => page.getByTestId("key-pulse").evaluate((e) => e.getAnimations().length);

try {
  // Keyboard only.
  await page.goto(BASE);
  await page.waitForLoadState("networkidle");
  await page.locator("#username").focus();
  await page.keyboard.type("keyboard_user");
  await page.keyboard.press("Enter");
  assert.equal(await focused(), "password");
  assert.equal(await page.locator(".field.pulsing #username").count(), 1);
  assert.equal(await page.locator(".field.lit #password").count(), 1);
  await page.keyboard.type("not-the-password", { delay: 30 });
  assert((await animations()) > 0, "keystrokes should pulse");
  assert.equal(await page.locator("#password").getAttribute("type"), "password");
  await page.screenshot({ path: "verify-output/console.png" });
  await page.keyboard.press("Tab");
  assert.equal(await focused(), "remember");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.getByText("Wrong username or password.").waitFor();
  const leaks = sent.filter((s) => /timing|keystroke|interval/i.test(s));
  assert.equal(leaks.length, 0);
  await page.locator("#username").fill("edited_again");
  console.log("PASS keyboard only: Enter handoff, key pulse, masked, sign-in submits, username editable");

  // Paste.
  await page.evaluate(() => navigator.clipboard.writeText("pasted-secret-value"));
  await page.locator("#password").fill("");
  await page.getByTestId("key-pulse").evaluate((e) => e.getAnimations().forEach((a) => a.cancel()));
  await page.locator("#password").focus();
  await page.keyboard.press("Control+V");
  assert.equal(await page.locator("#password").inputValue(), "pasted-secret-value");
  assert.equal(await animations(), 0);
  console.log("PASS paste works and does not pulse");

  // Reduced motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.locator("#username").fill("calm_user");
  await page.locator("#username").press("Enter");
  await page.keyboard.type("abc");
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  console.log("PASS reduced motion: no animations, handoff still works");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // Manual theme, then two controlled weather conditions.
  const picker = page.getByLabel("Theme");
  await picker.selectOption("ocean");
  await themed("ocean");
  await picker.selectOption("auto");
  weather = { weather_code: 0, is_day: 0 };
  await page.getByLabel("City").fill("Testville");
  await page.getByLabel("City").press("Enter");
  await themed("universe");
  weather = { weather_code: 63, is_day: 1 };
  await page.getByRole("button", { name: "Update" }).click();
  await themed("ocean");
  weather = { weather_code: 0, is_day: 1 };
  await page.getByRole("button", { name: "Update" }).click();
  await themed("nature");
  await page.getByTestId("weather").filter({ hasText: "Clear, day · updated" }).waitFor();
  await page.screenshot({ path: "verify-output/weather-nature.png" });
  console.log("PASS clear night=Universe, rain=Ocean, clear day=Nature, update time shown");

  offline = true;
  await page.reload();
  await page.getByTestId("weather").filter({ hasText: "Weather unavailable. Keeping last theme." }).waitFor();
  assert.equal(await theme(), "nature");
  console.log("PASS provider offline keeps last theme after reload");

  await picker.selectOption("universe");
  offline = false;
  weather = { weather_code: 63, is_day: 1 };
  await page.reload();
  await themed("universe");
  assert.equal(await picker.inputValue(), "universe");
  console.log("PASS manual override saved and not changed by weather");

  await page.setViewportSize({ width: 420, height: 800 });
  assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
  await page.screenshot({ path: "verify-output/console-narrow.png" });
} finally {
  await browser.close();
}

// Live provider, not simulated: reported separately.
const geo = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&name=Delhi").then((r) => r.json(), () => null);
console.log(geo?.results ? "PASS Open-Meteo reachable" : "NOT VERIFIED Open-Meteo unreachable");
