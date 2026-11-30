import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";
import { waitForSavedSettings } from "./browser-storage.mjs";

const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 740 } });
  let loads = 0;
  await page.route("http://localhost:1234/v1/models", async route => {
    loads++;
    const data = Array.from({ length: 65 }, (_, i) => ({ id: `vendor/model-${String(i).padStart(3, "0")}`, name: `Example ${i}` }));
    data.push({ id: "vendor/special", name: "Special Choice" });
    await route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: { data } });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("main-model");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.locator(".composer .model-pill").click();
  const dialog = page.getByRole("dialog", { name: "Choose model" });
  const search = dialog.getByRole("searchbox", { name: "Search models" });
  const local = dialog.getByRole("region", { name: "LM Studio" });
  assert.equal(await dialog.locator(".model-results section").first().getAttribute("aria-label"), "LM Studio");
  await dialog.getByText("Search covers configured and loaded models. Load a provider to search its list.").waitFor();
  await search.fill("special LM studio");
  assert.equal(loads, 0, "search must not load a remote catalog automatically");
  await dialog.getByText("No matching models in loaded lists. Change the search or load a provider.").waitFor();
  await local.getByRole("button", { name: "Load models" }).click();
  await local.getByRole("button", { name: /Special Choice/ }).waitFor();
  assert.equal(await dialog.locator(".model-match-count").innerText(), "1 matching model");
  assert.equal(loads, 1);
  assert.equal(await search.inputValue(), "special LM studio");
  await local.getByText("1 model", { exact: true }).waitFor();
  assert.equal(await local.locator(".model-option").count(), 1);
  await search.fill("");
  assert.equal(await local.locator(".model-option").count(), 30);
  await local.getByRole("button", { name: "Show more models" }).click();
  assert.equal(await local.locator(".model-option").count(), 60);
  await search.fill("MODEL-064 vendor");
  await local.getByRole("button", { name: /Example 64/ }).waitFor();
  assert.equal(await local.locator(".model-option").count(), 1);
  const metrics = await dialog.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
  assert.ok(metrics.scroll <= metrics.width + 1, "mobile selector should not overflow horizontally");
  await local.getByRole("button", { name: /Example 64/ }).click();
  assert.match(await page.locator(".composer .model-pill").getAttribute("title"), /model-064/);
  for (const [language, searchLabel] of [["ms", "Cari model"], ["zh-CN", "搜索模型"]]) {
    await page.locator(".topbar-more summary").click();
    await page.locator(".topbar-more .topbar-menu-select select").first().selectOption(language);
    await waitForSavedSettings(page, { language });
    await page.locator(".topbar-more").evaluate(el => { el.open = false; });
    await page.locator(".composer .model-pill").click();
    const localized = page.locator(".model-dialog[open]");
    await localized.getByRole("searchbox", { name: searchLabel }).fill("model-064");
    await localized.locator(".model-match-count").waitFor();
    assert.equal(await localized.locator(".model-option").count(), 1);
    await localized.locator(".model-dialog-heading button").click();
    await localized.waitFor({ state: "detached" });
  }
  console.log("PASS: grouped model search, explicit loading, multi-term matching and pagination");
} finally { await browser.close(); }
