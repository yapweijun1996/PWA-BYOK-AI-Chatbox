import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";
import { waitForSavedSettings } from "./browser-storage.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("local");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await waitForSavedSettings(page, { provider: "lmstudio" });
  await page.getByRole("button", { name: "Back to chat" }).click();
  const ids = Array.from(
    { length: 24 },
    (_, i) =>
      `vendor/${"long-model-name-".repeat(8)}${String(i).padStart(2, "0")}`,
  );
  await page.evaluate(
    (modelIds) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("luma-chat");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("settings", "readwrite");
          const store = tx.objectStore("settings");
          const read = store.get("settings");
          read.onsuccess = () => {
            const s = read.result;
            s.favoriteModels = modelIds.map((id) => ({
              provider: "openrouter",
              id,
            }));
            s.modelSelections = modelIds.slice(0, 18).map((id, i) => ({
              provider: "openrouter",
              id,
              count: 18 - i,
              lastSelected: 100 + i,
            }));
            store.put(s, "settings");
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    ids,
  );
  await page.reload();
  const trigger = page.locator(".composer .model-pill");
  await trigger.click();
  const dialog = page.locator(".model-dialog[open]");
  const filter = dialog.getByLabel("Filter by provider");
  await filter.selectOption("openrouter");
  const manager = dialog.locator(".model-manage");
  await manager.locator(":scope > summary").click();
  const groups = manager.locator(".model-manage-group");
  const favorites = groups.nth(0),
    usage = groups.nth(1);
  await favorites.locator(".model-manage-row").first().waitFor();
  await dialog.getByText("Close management to return to models.").waitFor();
  assert.equal(
    await filter.isVisible(),
    false,
    "filters collapse while managing on narrow screens",
  );
  assert.equal(
    await dialog.getByRole("searchbox", { name: "Search models" }).isVisible(),
    false,
    "management uses a focused mobile layout",
  );
  assert.equal(
    await dialog
      .getByRole("button", { name: "Favorites", exact: true })
      .isVisible(),
    false,
  );

  const resultPane = dialog.locator(".model-results");
  assert.ok(
    (await resultPane.boundingBox()).height >= 160,
    "management keeps useful space on a short screen",
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "dialog fits the mobile width",
  );
  const list = favorites.locator(".model-manage-list");
  assert.equal(
    await list.evaluate((el) => getComputedStyle(el).overflowY),
    "visible",
    "mobile management uses the outer scroll region",
  );
  const first = favorites.locator(".model-manage-row").first();
  const metrics = await first.evaluate((el) => {
    const row = el.getBoundingClientRect(),
      name = el.querySelector(".model-manage-identity").getBoundingClientRect(),
      actions = el
        .querySelector(".model-manage-actions")
        .getBoundingClientRect();
    return {
      width: row.width,
      height: row.height,
      nameWidth: name.width,
      nameBottom: name.bottom,
      actionsTop: actions.top,
      overflow: el.scrollWidth > el.clientWidth + 1,
      buttons: [...el.querySelectorAll(".model-manage-actions button")].map(
        (button) => {
          const rect = button.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        },
      ),
    };
  });
  assert.ok(
    metrics.nameWidth >= metrics.width * 0.85,
    "long names use the full row width",
  );
  assert.ok(
    metrics.actionsTop >= metrics.nameBottom - 1,
    "actions sit beneath the identity",
  );
  assert.ok(
    metrics.height < 170 && !metrics.overflow,
    "collapsed long IDs have bounded height without overflow",
  );
  assert.ok(
    metrics.buttons.every(
      (button) => button.width >= 44 && button.height >= 44,
    ),
  );
  const idDetails = first.locator(".model-identity-details");
  const idToggle = idDetails.locator(":scope > summary");
  assert.match(
    await idToggle.getAttribute("aria-label"),
    /Toggle full model ID/,
  );
  assert.equal(await idDetails.locator("code").isVisible(), false);
  await idToggle.tap();
  assert.equal(
    await idDetails.locator("code").isVisible(),
    true,
    "touch expands the full ID",
  );
  await idToggle.tap();
  assert.equal(
    await idDetails.locator("code").isVisible(),
    false,
    "touch collapses the ID",
  );
  await idToggle.focus();
  await page.keyboard.press("Enter");
  assert.equal(await idDetails.locator("code").innerText(), ids[0]);
  assert.equal(
    await idDetails
      .locator("code")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "expanded ID wraps without clipping",
  );
  assert.equal(
    await idToggle.evaluate((el) => document.activeElement === el),
    true,
  );
  await page.keyboard.press("Enter");
  assert.equal(await idDetails.locator("code").isVisible(), false);
  if (process.env.MODEL_MANAGE_SCREENSHOT)
    await page.screenshot({ path: process.env.MODEL_MANAGE_SCREENSHOT });
  const move = favorites.getByRole("button", {
    name: `Move ${ids[1]} · OpenRouter up`,
  });
  await move.scrollIntoViewIfNeeded();
  await move.focus();
  await page.keyboard.press("Enter");
  assert.match(
    await favorites.locator(".model-manage-row").first().innerText(),
    /01/,
  );
  assert.equal(
    await move.evaluate((el) => document.activeElement === el),
    true,
    "keyboard focus follows the moved model",
  );
  await favorites.locator(".model-manage-section > summary").click();
  assert.equal(
    await list.isVisible(),
    false,
    "favorite section can be collapsed",
  );
  const usageList = usage.locator(".model-manage-list");
  await usageList.locator(".model-manage-row").first().waitFor();
  const remove = usage.getByRole("button", {
    name: `Remove usage for ${ids[0]} · OpenRouter`,
  });
  await remove.scrollIntoViewIfNeeded();
  await remove.click();
  assert.equal(await usageList.locator(".model-manage-row").count(), 17);
  assert.equal(
    await usage
      .getByRole("button", { name: `Remove usage for ${ids[1]} · OpenRouter` })
      .evaluate((el) => document.activeElement === el),
    true,
    "removal keeps focus in the management list",
  );
  await usage.locator(".model-manage-section > summary").click();
  assert.equal(
    await usageList.isVisible(),
    false,
    "usage section can be collapsed",
  );
  const clear = manager.getByRole("button", {
    name: "Clear usage history",
    exact: true,
  });
  await clear.click();
  const confirm = manager.getByRole("group", {
    name: "Confirm clear usage history",
  });
  assert.equal(
    await confirm
      .getByRole("button", { name: "Cancel" })
      .evaluate((el) => document.activeElement === el),
    true,
  );
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Clear usage history",
  );
  await clear.click();
  await confirm
    .getByRole("button", { name: "Clear usage history", exact: true })
    .click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "Model usage history cleared." })
    .waitFor();
  assert.equal(
    await favorites.locator(".model-manage-row").count(),
    24,
    "clearing usage keeps favorites",
  );
  await manager.locator(":scope > summary").click();
  assert.equal(await filter.isVisible(), true);
  assert.equal(
    await filter.inputValue(),
    "openrouter",
    "closing management preserves filters",
  );
  await page.setViewportSize({ width: 568, height: 320 });
  await manager.locator(":scope > summary").click();
  await favorites.locator(".model-manage-row").first().waitFor();
  assert.ok(
    (await resultPane.boundingBox()).height >= 70,
    "landscape still offers a scrollable management area",
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "landscape dialog does not overflow horizontally",
  );
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  const replaceShortcuts = async (
    favoriteModels,
    modelSelections,
    language,
  ) => {
    await page.evaluate(
      ({ favoriteModels, modelSelections, language }) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open("luma-chat");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("settings", "readwrite");
            const store = tx.objectStore("settings");
            const read = store.get("settings");
            read.onsuccess = () =>
              store.put(
                {
                  ...read.result,
                  favoriteModels,
                  modelSelections,
                  ...(language ? { language } : {}),
                },
                "settings",
              );
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onabort = () => reject(tx.error);
          };
        }),
      { favoriteModels, modelSelections, language },
    );
    await page.reload();
    await trigger.click();
    await manager.locator(":scope > summary").click();
  };
  await replaceShortcuts([{ provider: "openrouter", id: "vendor/only" }], []);
  await manager
    .getByRole("button", {
      name: "Remove vendor/only · OpenRouter from favorites",
    })
    .click();
  await manager.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement === document.querySelector(".model-search"),
  );
  assert.equal(
    await dialog.getByRole("searchbox", { name: "Search models" }).isVisible(),
    true,
    "search returns after removing the last item",
  );
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await replaceShortcuts(
    [],
    [{ provider: "openrouter", id: "vendor/only", count: 1, lastSelected: 10 }],
  );
  await manager
    .getByRole("button", { name: "Clear usage history", exact: true })
    .click();
  await manager
    .getByRole("group", { name: "Confirm clear usage history" })
    .getByRole("button", { name: "Clear usage history", exact: true })
    .click();
  await manager.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement === document.querySelector(".model-search"),
  );
  assert.equal(
    await dialog.getByRole("searchbox", { name: "Search models" }).isVisible(),
    true,
    "search returns after clearing the last record",
  );
  await dialog.locator(".model-dialog-heading button").click();
  for (const [language, prefix] of [
    ["zh-CN", "展开或收起"],
    ["ms", "Togol ID model penuh"],
  ]) {
    await replaceShortcuts(
      [{ provider: "openrouter", id: ids[0] }],
      [],
      language,
    );
    const row = manager.locator(".model-manage-row").first();
    await row.waitFor();
    assert.ok(
      (
        await row
          .locator(".model-identity-details > summary")
          .getAttribute("aria-label")
      ).startsWith(prefix),
      `long ID control is localized for ${language}`,
    );
    assert.equal(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      true,
      `dialog fits in ${language}`,
    );
    for (const button of await row
      .locator(".model-manage-actions button")
      .all())
      assert.ok((await button.boundingBox()).height >= 44);
    await dialog.locator(".model-dialog-heading button").click();
  }
  console.log(
    "PASS: mobile and landscape model management, long IDs, single scrolling, reorder, focus, localization and clear",
  );
} finally {
  await browser.close();
}
