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
  const original = Array.from({ length: 100 }, (_, i) => ({
    provider: "openrouter",
    id: `model-${String(i).padStart(3, "0")}`,
  }));
  const write = async (change, arg) =>
    page.evaluate(
      ({ change, arg }) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open("luma-chat");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result,
              tx = db.transaction("settings", "readwrite"),
              store = tx.objectStore("settings"),
              read = store.get("settings");
            read.onsuccess = () => {
              const s = read.result;
              s.favoriteModels =
                change === "replace" ? arg : [...s.favoriteModels, ...arg];
              store.put(s, "settings");
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onabort = () => reject(tx.error);
          };
        }),
      { change, arg },
    );
  await write("replace", original);
  await page.reload();
  await page.locator(".composer .model-pill").click();
  const dialog = page.locator(".model-dialog[open]"),
    manager = dialog.locator(".model-manage");
  await manager.locator(":scope > summary").click();
  await manager
    .getByRole("button", { name: "Select favorites", exact: true })
    .click();
  for (const id of ["model-000", "model-001"])
    await manager
      .getByRole("checkbox", { name: `Select ${id} · OpenRouter` })
      .check();
  await manager
    .getByRole("button", { name: "Remove selected favorites" })
    .click();
  await manager
    .getByRole("button", { name: "Remove favorites", exact: true })
    .click();
  const undo = manager.getByRole("button", { name: "Undo removal" });
  await undo.waitFor();
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "undo fits a narrow viewport",
  );
  const newItems = [
    { provider: "openai", id: "external-1" },
    { provider: "openai", id: "external-2" },
  ];
  await write("append", newItems);
  await undo.click();
  await manager.getByText("Could not restore favorites. Try again.").waitFor();
  await undo.click();
  await manager
    .getByText(
      "Cannot restore: remove other favorites first to stay within the 100-model limit.",
    )
    .waitFor();
  for (const id of ["model-002", "model-003"]) {
    await manager
      .getByRole("button", { name: `Remove ${id} · OpenRouter from favorites` })
      .click();
    await manager
      .getByRole("button", { name: `Remove ${id} · OpenRouter from favorites` })
      .waitFor({ state: "detached" });
  }
  await undo.click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "Favorites restored." })
    .waitFor();
  const saved = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("luma-chat");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result,
            tx = db.transaction("settings"),
            get = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            db.close();
            resolve(get.result.favoriteModels);
          };
        };
      }),
  );
  assert.deepEqual(
    saved,
    [original[0], original[1], ...original.slice(4), ...newItems],
    "undo restores original order without overwriting later edits",
  );
  await page.reload();
  await page.locator(".composer .model-pill").click();
  await manager.locator(":scope > summary").click();
  assert.equal(
    await manager.getByRole("button", { name: "Undo removal" }).count(),
    0,
    "undo does not persist across reload",
  );
  await manager
    .getByRole("button", {
      name: "Remove model-000 · OpenRouter from favorites",
    })
    .waitFor();
  console.log(
    "PASS: bulk undo, cross-tab conflict recovery, favorite limit, preserved later edits and persistence",
  );
} finally {
  await browser.close();
}
