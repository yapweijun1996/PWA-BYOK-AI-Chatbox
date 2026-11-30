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
    viewport: { width: 320, height: 650 },
  });
  await page.route("https://openrouter.ai/api/v1/models", (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        data: [
          {
            id: "vendor/zero",
            name: "Zero",
            pricing: { prompt: "0", completion: "0" },
          },
          {
            id: "vendor/paid",
            name: "Paid",
            pricing: { prompt: "0.000001", completion: "0.000002" },
          },
          { id: "vendor/unknown", name: "Unknown" },
        ],
      },
    }),
  );
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("local");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await waitForSavedSettings(page, { provider: "lmstudio" });
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("luma-chat");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("settings", "readwrite");
          const store = tx.objectStore("settings");
          const read = store.get("settings");
          read.onsuccess = () => {
            const settings = read.result;
            settings.favoriteModels = ["zero", "paid", "unknown"].map((id) => ({
              provider: "openrouter",
              id: `vendor/${id}`,
            }));
            settings.modelSelections = [
              {
                provider: "openrouter",
                id: "vendor/zero",
                count: 3,
                lastSelected: 10,
              },
              {
                provider: "openrouter",
                id: "vendor/paid",
                count: 1,
                lastSelected: 30,
              },
              {
                provider: "openrouter",
                id: "vendor/unknown",
                count: 2,
                lastSelected: 20,
              },
            ];
            store.put(settings, "settings");
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  const trigger = page.locator(".composer .model-pill");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Choose model" });
  const router = dialog.getByRole("region", { name: "OpenRouter" });
  await router.getByRole("button", { name: "Load models" }).click();
  await router.locator('[data-state="success"]').waitFor();
  await dialog.getByLabel("Filter by provider").selectOption("openrouter");
  await dialog.locator(".model-price-range > summary").click();
  for (const field of await dialog.locator(".model-price-fields input").all())
    assert.ok(
      (await field.boundingBox()).height >= 44,
      "price inputs support touch",
    );
  await dialog.getByLabel("Minimum input price").fill("1");
  await dialog.getByLabel("Maximum input price").fill("2");
  await dialog.getByLabel("Minimum output price").fill("2");
  await dialog.getByLabel("Maximum output price").fill("4");
  assert.deepEqual(
    await router.locator(".model-option strong").allTextContents(),
    ["Paid"],
    "boundaries are inclusive in USD per million",
  );
  await dialog
    .getByText(
      "Price ranges require known input and output rates. Other charges may apply.",
    )
    .waitFor();
  await dialog.getByLabel("Filter by text token price").selectOption("unknown");
  assert.equal(
    await router.locator(".model-option").count(),
    0,
    "unknown prices cannot match a numeric range",
  );
  await dialog.getByLabel("Filter by text token price").selectOption("all");
  await dialog.getByLabel("Maximum input price").fill("0");
  await dialog.getByText("Minimum must not exceed maximum.").waitFor();
  assert.equal(
    await dialog.getByLabel("Minimum input price").getAttribute("aria-invalid"),
    "true",
  );
  assert.equal(
    await dialog
      .getByLabel("Minimum output price")
      .getAttribute("aria-invalid"),
    null,
  );
  assert.equal(await router.locator(".model-option").count(), 0);
  await dialog.getByLabel("Maximum input price").fill("abc");
  await dialog
    .getByText("Enter non-negative decimal amounts using a dot.")
    .waitFor();
  await dialog.getByRole("button", { name: "Clear price range" }).click();
  assert.equal(await router.locator(".model-option").count(), 3);
  await dialog.getByLabel("Filter by provider").selectOption("all");
  await dialog.locator(".model-manage > summary").click();
  const favorites = dialog.locator(".model-manage-group").nth(0);
  const usage = dialog.locator(".model-manage-group").nth(1);
  await favorites.locator(".model-manage-row").first().waitFor();
  assert.ok(
    await favorites
      .locator(".model-manage-row")
      .first()
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    "management row fits mobile",
  );
  assert.ok(
    (
      await favorites
        .getByRole("button", { name: "Move vendor/paid · OpenRouter up" })
        .boundingBox()
    ).height >= 44,
  );
  await favorites
    .getByRole("button", { name: "Move vendor/paid · OpenRouter up" })
    .click();
  assert.match(
    await favorites.locator(".model-manage-row").first().innerText(),
    /vendor\/paid/,
  );
  await dialog.getByLabel("Sort usage by").selectOption("recent");
  assert.match(
    await usage.locator(".model-manage-row").first().innerText(),
    /vendor\/paid/,
  );
  await dialog.locator(".model-manage > summary").click();
  await dialog.getByRole("button", { name: "Favorites", exact: true }).click();
  assert.deepEqual(
    await router.locator(".model-option strong").allTextContents(),
    ["Paid", "Zero", "Unknown"],
  );
  await dialog
    .getByRole("button", { name: "Frequently used", exact: true })
    .click();
  assert.deepEqual(
    await router.locator(".model-option strong").allTextContents(),
    ["Paid", "Unknown", "Zero"],
  );
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("luma-chat");
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings");
          const get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const x = get.result;
            db.close();
            resolve(
              x?.frequentModelSort === "recent" &&
                x?.favoriteModels?.[0]?.id === "vendor/paid",
            );
          };
        };
      }),
  );
  await page.reload();
  await trigger.click();
  await dialog.locator(".model-manage > summary").click();
  assert.equal(await dialog.getByLabel("Sort usage by").inputValue(), "recent");
  assert.match(
    await favorites.locator(".model-manage-row").first().innerText(),
    /vendor\/paid/,
  );
  await usage
    .getByRole("button", {
      name: "Remove usage for vendor/unknown · OpenRouter",
    })
    .click();
  assert.equal(await usage.locator(".model-manage-row").count(), 2);
  assert.equal(await favorites.locator(".model-manage-row").count(), 3);
  const clear = dialog.getByRole("button", {
    name: "Clear usage history",
    exact: true,
  });
  await clear.click();
  const confirmation = dialog.getByRole("group", {
    name: "Confirm clear usage history",
  });
  assert.ok(await confirmation.getAttribute("aria-describedby"));
  await confirmation
    .getByText(
      "Clear all model usage counts on this device? Favorites and conversations will be kept.",
    )
    .waitFor();
  assert.equal(
    await confirmation
      .getByRole("button", { name: "Cancel" })
      .evaluate((el) => document.activeElement === el),
    true,
  );
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Clear usage history",
  );
  assert.equal(await usage.locator(".model-manage-row").count(), 2);
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("luma-chat");
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings");
          const get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const x = get.result;
            db.close();
            resolve(x?.modelSelections?.length === 2);
          };
        };
      }),
  );
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (
        this.name === "settings" &&
        Array.isArray(value?.modelSelections) &&
        value.modelSelections.length === 0
      ) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Simulated failure", "QuotaExceededError");
      }
      return original.call(this, value, ...rest);
    };
  });
  await clear.click();
  await confirmation
    .getByRole("button", { name: "Clear usage history" })
    .click();
  await confirmation
    .getByText("Could not clear usage history. Try again.")
    .waitFor();
  assert.equal(
    await usage.locator(".model-manage-row").count(),
    2,
    "failed save restores existing usage",
  );
  await confirmation
    .getByRole("button", { name: "Clear usage history" })
    .click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "Model usage history cleared." })
    .waitFor();
  assert.equal(
    await favorites.locator(".model-manage-row").count(),
    3,
    "clearing usage preserves favorites",
  );
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("luma-chat");
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings");
          const get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const x = get.result;
            db.close();
            resolve(
              x?.modelSelections?.length === 0 &&
                x?.favoriteModels?.length === 3,
            );
          };
        };
      }),
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "mobile controls do not overflow",
  );
  console.log(
    "PASS: model shortcut ordering, persisted sort, price ranges, confirmation and failed-save recovery",
  );
} finally {
  await browser.close();
}
