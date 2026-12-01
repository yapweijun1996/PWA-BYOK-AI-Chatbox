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
  const modelIds = Array.from(
    { length: 98 },
    (_, i) => i === 97 ? `${"vendor/".repeat(8)}tailmarker` : `vendor/model-${String(i).padStart(3, "0")}`,
  );
  let catalogLoads = 0;
  await page.route("https://openrouter.ai/api/v1/models", (route) => {
    catalogLoads++;
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        data: modelIds.map((id, index) => ({
          id,
          name: index === 1 ? "Vision Special 001" : `Example ${index}`,
        })),
      },
    });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("local");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await waitForSavedSettings(page, { provider: "lmstudio" });
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.evaluate(
    (ids) =>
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
            s.favoriteModels = [
              ...ids.map((id) => ({ provider: "openrouter", id })),
              { provider: "openai", id: "vendor/shared" },
              { provider: "lmstudio", id: "vendor/shared" },
            ];
            s.modelSelections = [
              {
                provider: "openrouter",
                id: ids[1],
                count: 4,
                lastSelected: 10,
              },
              {
                provider: "openrouter",
                id: ids[80],
                count: 2,
                lastSelected: 20,
              },
              {
                provider: "openai",
                id: "vendor/shared",
                count: 1,
                lastSelected: 30,
              },
            ];
            store.put(s, "settings");
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    modelIds,
  );
  await page.reload();
  const trigger = page.locator(".composer .model-pill");
  await trigger.click();
  const dialog = page.locator(".model-dialog[open]");
  const router = dialog.getByRole("region", { name: "OpenRouter" });
  await router.getByRole("button", { name: "Load models" }).click();
  await router.locator('[data-state="success"]').waitFor();
  const manager = dialog.locator(".model-manage");
  await manager.locator(":scope > summary").click();
  const favorites = manager.locator(".model-manage-group").nth(0),
    usage = manager.locator(".model-manage-group").nth(1);
  await favorites.locator(".model-manage-row").first().waitFor();
  assert.equal(await favorites.locator(".model-manage-row").count(), 100);
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  const search = manager.getByRole("searchbox", {
    name: "Search saved models",
  });
  await search.fill("OpenRouter special vision");
  assert.equal(
    await favorites.locator(".model-manage-row").count(),
    1,
    "search matches provider and loaded name together",
  );
  assert.equal(await usage.locator(".model-manage-row").count(), 1);
  await favorites.getByText("Vision Special 001").waitFor();
  assert.deepEqual(
    await favorites.locator(".model-manage-row mark").allTextContents(),
    ["Vision", "Special", "OpenRouter"],
    "each matching name and provider term is highlighted",
  );
  assert.deepEqual(await usage.locator(".model-manage-row mark").allTextContents(), ["Vision", "Special", "OpenRouter"]);
  await manager
    .getByRole("status")
    .filter({ hasText: "1 favorite and 1 usage record match." })
    .waitFor();
  assert.equal(catalogLoads, 1, "management search does not fetch a catalog");
  const up = favorites.getByRole("button", {
    name: "Move vendor/model-001 · OpenRouter up",
  });
  assert.equal(
    await up.getAttribute("aria-disabled"),
    "true",
    "reorder is disabled while filtered",
  );
  await up.evaluate((el) => el.click());
  await manager
    .getByText("Clear the management search to reorder favorites.")
    .waitFor();
  await search.press("Escape");
  assert.equal(await search.inputValue(), "");
  assert.equal(await manager.locator("mark").count(), 0, "clearing the query removes highlights");
  assert.equal(
    await dialog.isVisible(),
    true,
    "Escape clears manager search before closing dialog",
  );
  await search.fill("tailmarker");
  const longMatch = favorites.locator(".model-identity-preview mark");
  await longMatch.waitFor();
  assert.equal(await longMatch.textContent(), "tailmarker");
  assert.equal(await longMatch.evaluate((el) => {
    const preview = el.closest(".model-identity-preview");
    return preview.scrollHeight <= preview.clientHeight;
  }), true, "matches at the end of long IDs remain visible");
  await search.fill("");
  assert.match(
    await favorites.locator(".model-manage-row").first().innerText(),
    /model-000/,
    "filtered reorder does not alter order",
  );
  await search.fill("no-such-saved-model");
  await search.evaluate((el) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    ),
  );
  assert.equal(
    await search.inputValue(),
    "no-such-saved-model",
    "Escape during IME composition does not clear search",
  );
  await manager.getByText("No matching favorites.").waitFor();
  await manager.getByText("No matching usage records.").waitFor();
  await manager
    .getByRole("status")
    .filter({ hasText: "0 favorites and 0 usage records match." })
    .waitFor();
  await search.fill("vendor/model-00");
  assert.equal(await favorites.locator(".model-manage-row").count(), 10);
  await manager
    .getByRole("button", { name: "Select favorites", exact: true })
    .click();
  assert.ok(
    (await favorites.locator(".model-batch-checkbox").first().boundingBox())
      .width >= 44,
    "checkbox label is touch-sized",
  );
  await manager.getByRole("button", { name: "Select all matching" }).click();
  await manager
    .getByRole("status")
    .filter({ hasText: "10 selected" })
    .waitFor();
  await manager
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await manager.getByRole("status").filter({ hasText: "0 selected" }).waitFor();
  await manager.getByRole("button", { name: "Select all matching" }).click();
  await manager
    .getByRole("status")
    .filter({ hasText: "10 selected" })
    .waitFor();
  await search.fill("shared");
  await manager
    .getByRole("status")
    .filter({ hasText: "10 outside this search" })
    .waitFor();
  await favorites
    .getByRole("checkbox", { name: "Select vendor/shared · OpenAI" })
    .check();
  await manager
    .getByRole("status")
    .filter({ hasText: "11 selected" })
    .waitFor();
  if (process.env.MODEL_BATCH_SCREENSHOT) {
    await manager.locator(".model-batch-toolbar").scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.MODEL_BATCH_SCREENSHOT });
  }
  const initiate = manager.getByRole("button", {
    name: "Remove selected favorites",
  });
  await initiate.click();
  const confirmation = manager.getByRole("group", {
    name: "Confirm remove favorites",
  });
  await confirmation
    .getByText(
      "Remove 11 selected favorites? Usage records and conversations will be kept.",
    )
    .waitFor();
  assert.equal(
    await confirmation
      .getByRole("button", { name: "Cancel" })
      .evaluate((el) => document.activeElement === el),
    true,
  );
  assert.equal(
    await search.isDisabled(),
    true,
    "selection snapshot stays fixed during confirmation",
  );
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Remove selected favorites",
  );
  await manager
    .getByRole("status")
    .filter({ hasText: "11 selected" })
    .waitFor();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (this.name === "settings" && value?.favoriteModels?.length === 89) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Simulated failure", "QuotaExceededError");
      }
      return original.call(this, value, ...rest);
    };
  });
  await initiate.click();
  await confirmation
    .getByRole("button", { name: "Remove favorites", exact: true })
    .click();
  await confirmation
    .getByText("Could not remove favorites. Try again.")
    .waitFor();
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("luma-chat");
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings");
          const get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const s = get.result;
            db.close();
            resolve(
              s?.favoriteModels?.length === 100 &&
                s?.modelSelections?.length === 3,
            );
          };
        };
      }),
  );
  await page.evaluate(() => {
    window.__favoriteWrites = 0;
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (this.name === "settings" && value?.favoriteModels?.length === 89)
        window.__favoriteWrites++;
      return original.call(this, value, ...rest);
    };
  });
  await confirmation
    .getByRole("button", { name: "Remove favorites", exact: true })
    .evaluate((el) => {
      el.click();
      el.click();
    });
  await dialog
    .getByRole("status")
    .filter({ hasText: "11 favorites removed." })
    .waitFor();
  assert.equal(
    await page.evaluate(() => window.__favoriteWrites),
    1,
    "duplicate confirmation produces one write",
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
            const s = get.result;
            db.close();
            resolve(
              s?.favoriteModels?.length === 89 &&
                s?.modelSelections?.length === 3 &&
                s.favoriteModels.some(
                  (x) => x.provider === "lmstudio" && x.id === "vendor/shared",
                ) &&
                !s.favoriteModels.some(
                  (x) => x.provider === "openai" && x.id === "vendor/shared",
                ) &&
                !s.favoriteModels.some((x) => x.id === "vendor/model-001"),
            );
          };
        };
      }),
  );
  await manager
    .getByRole("button", { name: "Select favorites", exact: true })
    .click();
  await favorites
    .getByRole("checkbox", { name: "Select vendor/shared · LM Studio" })
    .check();
  await initiate.click();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("luma-chat");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings", "readwrite");
          const store = tx.objectStore("settings");
          const get = store.get("settings");
          get.onsuccess = () =>
            store.put(
              {
                ...get.result,
                favoriteModels: [
                  ...get.result.favoriteModels,
                  { provider: "openrouter", id: "vendor/external" },
                ],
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
  );
  await confirmation
    .getByRole("button", { name: "Remove favorites", exact: true })
    .click();
  await confirmation
    .getByText("Could not remove favorites. Try again.")
    .waitFor();
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("luma-chat");
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings");
          const get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const s = get.result;
            db.close();
            resolve(
              s?.favoriteModels?.length === 90 &&
                s.favoriteModels.some((x) => x.id === "vendor/external") &&
                s.favoriteModels.some(
                  (x) => x.provider === "lmstudio" && x.id === "vendor/shared",
                ),
            );
          };
        };
      }),
  );
  await confirmation
    .getByRole("button", { name: "Remove favorites", exact: true })
    .click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "1 favorite removed." })
    .waitFor();
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("luma-chat");
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings");
          const get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const s = get.result;
            db.close();
            resolve(
              s?.favoriteModels?.length === 89 &&
                s.favoriteModels.some((x) => x.id === "vendor/external") &&
                !s.favoriteModels.some(
                  (x) => x.provider === "lmstudio" && x.id === "vendor/shared",
                ) &&
                s.modelSelections.length === 3,
            );
          };
        };
      }),
  );
  await dialog.locator(".model-dialog-heading button").click();
  await page.reload();
  await trigger.click();
  await manager.locator(":scope > summary").click();
  await search.fill("Vision Special");
  await manager
    .getByRole("status")
    .filter({ hasText: "0 favorites and 0 usage records match." })
    .waitFor();
  await search.fill("model-080");
  assert.equal(
    await favorites.locator(".model-manage-row").count(),
    1,
    "saved ID remains searchable without loading the catalog",
  );
  assert.equal(catalogLoads, 1, "search after reload remains local");
  await search.fill("nothing");
  await manager
    .getByRole("button", { name: "Select favorites", exact: true })
    .click();
  assert.equal(
    await manager
      .getByRole("button", { name: "Select all matching" })
      .isDisabled(),
    true,
  );
  assert.equal(
    await manager
      .getByRole("button", { name: "Remove selected favorites" })
      .isDisabled(),
    true,
  );
  await dialog.locator(".model-dialog-heading button").click();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("luma-chat");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction("settings", "readwrite");
          const store = tx.objectStore("settings");
          const get = store.get("settings");
          get.onsuccess = () =>
            store.put(
              {
                ...get.result,
                favoriteModels: [{ provider: "openrouter", id: "vendor/only" }],
                modelSelections: [],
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
  );
  await page.reload();
  await trigger.click();
  await manager.locator(":scope > summary").click();
  await manager
    .getByRole("button", { name: "Select favorites", exact: true })
    .click();
  await manager
    .getByRole("checkbox", { name: "Select vendor/only · OpenRouter" })
    .check();
  await manager
    .getByRole("button", { name: "Remove selected favorites" })
    .click();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (
        this.name === "settings" &&
        Array.isArray(value?.favoriteModels) &&
        value.favoriteModels.length === 0
      ) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Simulated failure", "QuotaExceededError");
      }
      return original.call(this, value, ...rest);
    };
  });
  await confirmation
    .getByRole("button", { name: "Remove favorites", exact: true })
    .click();
  await confirmation
    .getByText("Could not remove favorites. Try again.")
    .waitFor();
  assert.equal(
    await confirmation.isVisible(),
    true,
    "the confirmation remains visible when the last favorite fails to save",
  );
  await confirmation
    .getByRole("button", { name: "Remove favorites", exact: true })
    .click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "1 favorite removed." })
    .waitFor();
  const undo = manager.getByRole("button", { name: "Undo removal" });
  await undo.waitFor();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (this.name === "settings" && value?.favoriteModels?.length === 1) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Simulated failure", "QuotaExceededError");
      }
      return original.call(this, value, ...rest);
    };
  });
  await undo.click();
  await manager.getByText("Could not restore favorites. Try again.").waitFor();
  assert.equal(await undo.isEnabled(), true, "failed undo can be retried");
  await undo.evaluate(el => { el.click(); el.click(); });
  await dialog.getByRole("status").filter({ hasText: "Favorites restored." }).waitFor();
  await manager.getByRole("button", { name: "Select favorites", exact: true }).click();
  await manager.getByRole("checkbox", { name: "Select vendor/only · OpenRouter" }).check();
  await manager.getByRole("button", { name: "Remove selected favorites" }).click();
  await confirmation.getByRole("button", { name: "Remove favorites", exact: true }).click();
  await undo.waitFor();
  await manager.getByRole("button", { name: "Dismiss" }).click();
  await manager.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement === document.querySelector(".model-search"));
  await dialog.locator(".model-dialog-heading button").click();
  for (const [language, label, selectText, undoLabel] of [
    ["zh-CN", "搜索已保存的模型", "选择收藏", "撤销移除"],
    ["ms", "Cari model yang disimpan", "Pilih kegemaran", "Buat asal pengalihan"],
  ]) {
    await page.evaluate(
      (language) =>
        new Promise((resolve, reject) => {
          const r = indexedDB.open("luma-chat");
          r.onerror = () => reject(r.error);
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction("settings", "readwrite");
            const store = tx.objectStore("settings");
            const get = store.get("settings");
            get.onsuccess = () =>
              store.put(
                {
                  ...get.result,
                  language,
                  favoriteModels: [
                    { provider: "openrouter", id: "vendor/only" },
                  ],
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
      language,
    );
    await page.reload();
    await trigger.click();
    await manager.locator(":scope > summary").click();
    await manager.getByRole("searchbox", { name: label }).waitFor();
    await manager
      .getByRole("button", { name: selectText, exact: true })
      .waitFor();
    assert.equal(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      true,
      `batch manager fits ${language}`,
    );
    await manager.getByRole("button", { name: selectText, exact: true }).click();
    await manager.locator(".model-batch-checkbox input").check();
    await manager.locator(".model-batch-toolbar > button").click();
    await manager.locator(".model-batch-confirm button").last().click();
    await manager.getByRole("button", { name: undoLabel, exact: true }).waitFor();
    assert.equal(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true, `undo fits ${language}`);
    await dialog.locator(".model-dialog-heading button").click();
  }
  console.log(
    "PASS: saved model search, cross-filter selection, atomic bulk removal, failures and cross-tab conflicts",
  );
} finally {
  await browser.close();
}
