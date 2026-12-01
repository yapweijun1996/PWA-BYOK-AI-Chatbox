import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";
import { waitForSavedSettings } from "./browser-storage.mjs";
import Color from "colorjs.io";

const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 740 } });
  let loads = 0;
  await page.route("http://localhost:1234/v1/models", async route => {
    loads++;
    const data = Array.from({ length: 65 }, (_, i) => ({ id: `vendor/model-${String(i).padStart(3, "0")}`, name: i === 64 ? "Example 64 exceptionally long model name for responsive layout" : `Example ${i}` }));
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
  const selected = local.locator('.model-option[aria-current="true"]');
  await selected.locator(".model-option-selected").getByText("Selected", { exact: true }).waitFor();
  assert.equal(await selected.locator(".model-option-content code").count(), 0, "identical model names and IDs should not repeat");
  for (const theme of ["light", "dark"]) {
    const colors = await selected.evaluate((element, themeName) => {
      document.documentElement.dataset.theme = themeName;
      const label = element.querySelector(".model-option-selected");
      const content = element.querySelector(".model-option-content");
      const group = element.closest("section").querySelector(".model-group-heading");
      const groupTitle = group.querySelector("h3"), count = group.querySelector(".model-count"), load = group.querySelector("button");
      const row = element.getBoundingClientRect(), text = content.getBoundingClientRect(), badge = label.getBoundingClientRect();
      return { foreground: getComputedStyle(label).color, background: getComputedStyle(element).backgroundColor, groupForeground: getComputedStyle(groupTitle).color, groupBackground: getComputedStyle(group).backgroundColor, countForeground: getComputedStyle(count).color, countBackground: getComputedStyle(count).backgroundColor, loadForeground: getComputedStyle(load).color, rowRight: row.right, textRight: text.right, badgeLeft: badge.left, badgeRight: badge.right, scroll: element.scrollWidth, width: element.clientWidth };
    }, theme);
    assert.ok(new Color(colors.foreground).contrast(new Color(colors.background), "WCAG21") >= 4.5, `${theme}: selected text contrast`);
    assert.ok(new Color(colors.groupForeground).contrast(new Color(colors.groupBackground), "WCAG21") >= 4.5, `${theme}: provider heading contrast`);
    assert.ok(new Color(colors.countForeground).contrast(new Color(colors.countBackground), "WCAG21") >= 4.5, `${theme}: model count contrast`);
    assert.ok(new Color(colors.loadForeground).contrast(new Color(colors.groupBackground), "WCAG21") >= 4.5, `${theme}: load action contrast`);
    assert.ok(colors.textRight <= colors.badgeLeft + 1 && colors.badgeRight <= colors.rowRight + 1 && colors.scroll <= colors.width + 1, `${theme}: model row should fit without overlap`);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(await selected.evaluate(element => getComputedStyle(element).borderTopWidth), "2px", "selected state remains distinct in forced colors");
  await page.emulateMedia({ forcedColors: "none" });
  const accessibility = await page.context().newCDPSession(page);
  const tree = await accessibility.send("Accessibility.getFullAXTree");
  assert.ok(tree.nodes.some(node => node.role?.value === "StaticText" && node.name?.value === "1 model"), "compact visual count keeps a complete accessible label");
  await accessibility.detach();
  await dialog.getByText("Search covers configured and loaded models. Load a provider to search its list.").waitFor();
  await search.fill("special LM studio");
  assert.equal(loads, 0, "search must not load a remote catalog automatically");
  await dialog.getByText("No matching models in loaded lists. Change the search or load a provider.").waitFor();
  await local.getByRole("button", { name: "Load models" }).click();
  await local.locator(".model-option").filter({ hasText: /Special Choice/ }).waitFor();
  assert.equal(await dialog.locator(".model-match-count").innerText(), "1 matching model");
  assert.equal(loads, 1);
  assert.equal(await search.inputValue(), "special LM studio");
  assert.equal(await local.locator(".model-count .visually-hidden").textContent(), "1 model");
  assert.equal(await local.locator(".model-option").count(), 1);
  assert.deepEqual(await local.locator("h3 mark").allTextContents(), ["LM", "Studio"]);
  assert.deepEqual(await local.locator(".model-option strong mark").allTextContents(), ["Special"]);
  assert.match(await local.locator(".model-option").getAttribute("aria-label"), /Special Choice/);
  for (const theme of ["light", "dark"]) {
    const colors = await local.locator(".model-option mark").first().evaluate((element, themeName) => {
      document.documentElement.dataset.theme = themeName;
      return { color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor };
    }, theme);
    assert.ok(new Color(colors.color).contrast(new Color(colors.background), "WCAG21") >= 4.5, `${theme}: highlight contrast`);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await page.emulateMedia({ forcedColors: "active" });
  const forced = await local.locator(".model-option mark").first().evaluate(element => ({ color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor }));
  assert.ok(new Color(forced.color).contrast(new Color(forced.background), "WCAG21") >= 4.5, "forced-colors highlight contrast");
  await page.emulateMedia({ forcedColors: "none" });
  await search.fill("");
  assert.equal(await local.locator("mark").count(), 0);
  assert.equal(await local.locator(".model-option").count(), 30);
  await local.getByRole("button", { name: "Show more models" }).click();
  assert.equal(await local.locator(".model-option").count(), 60);
  await search.fill("MODEL-064 vendor");
  await local.locator(".model-option").filter({ hasText: /Example 64/ }).waitFor();
  assert.equal(await local.locator(".model-option").count(), 1);
  const metrics = await dialog.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
  assert.ok(metrics.scroll <= metrics.width + 1, "mobile selector should not overflow horizontally");
  await local.locator(".model-option").filter({ hasText: /Example 64/ }).click();
  assert.match(await page.locator(".composer .model-pill").getAttribute("title"), /model-064/);
  await page.locator(".composer .model-pill").click();
  await search.fill("model-064");
  const longSelected = local.locator('.model-option[aria-current="true"]');
  await longSelected.getByText("Example 64 exceptionally long model name for responsive layout", { exact: true }).waitFor();
  const longLayout = await longSelected.evaluate(element => {
    const row = element.getBoundingClientRect(), text = element.querySelector(".model-option-content").getBoundingClientRect(), badge = element.querySelector(".model-option-selected").getBoundingClientRect();
    return { right: row.right, textRight: text.right, badgeLeft: badge.left, badgeRight: badge.right, scroll: element.scrollWidth, width: element.clientWidth };
  });
  assert.ok(longLayout.textRight <= longLayout.badgeLeft + 1 && longLayout.badgeRight <= longLayout.right + 1 && longLayout.scroll <= longLayout.width + 1, "long selected model names must wrap without clipping");
  await dialog.getByRole("button", { name: "Close model selector" }).click();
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
