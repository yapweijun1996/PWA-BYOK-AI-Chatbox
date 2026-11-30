import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 320, height: 568 },
  });
  await page.route("https://openrouter.ai/api/v1/models", (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        data: [
          {
            id: "vendor/zero",
            name: "Zero",
            architecture: { input_modalities: ["text", "image"] },
            supported_parameters: ["reasoning"],
            pricing: { prompt: "0", completion: "0" },
          },
          {
            id: "vendor/paid",
            name: "Paid",
            architecture: { input_modalities: ["text", "image"] },
            pricing: { prompt: "0.000001", completion: "0.000002" },
          },
          { id: "vendor/unknown", name: "Unknown" },
        ],
      },
    }),
  );
  await page.route("http://localhost:1234/v1/chat/completions", (route) =>
    route.fulfill({
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "text/event-stream",
      },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Reply" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    }),
  );
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("local");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  for (let i = 1; i <= 2; i++) {
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill(`Request ${i}`);
    await page.getByRole("button", { name: "Send message" }).click();
    await page
      .getByText("Reply", { exact: true })
      .nth(i - 1)
      .waitFor();
    await page.getByText("Saved locally", { exact: true }).last().waitFor();
  }
  await page.getByRole("button", { name: "Retry", exact: true }).last().click();
  await page
    .getByRole("dialog", { name: "Retry reply?" })
    .getByRole("button", { name: "Retry reply", exact: true })
    .click();
  await page.getByText("Reply", { exact: true }).nth(1).waitFor();
  await page.getByText("Saved locally", { exact: true }).last().waitFor();
  const trigger = page.locator(".composer .model-pill");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Choose model" });
  const router = dialog.getByRole("region", { name: "OpenRouter" });
  const results = dialog.locator(".model-results");
  for (const select of await dialog.locator(".model-filters select").all())
    assert.ok((await select.boundingBox()).height >= 44);
  assert.ok(
    (await results.boundingBox()).height >= 90,
    "short mobile screen retains room for results",
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  const scopeRects = await dialog
    .locator(".model-scopes button")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const r = button.getBoundingClientRect();
        const p = button.parentElement.getBoundingClientRect();
        return {
          height: r.height,
          left: r.left,
          right: r.right,
          parentLeft: p.left,
          parentRight: p.right,
        };
      }),
    );
  assert.ok(
    scopeRects.every(
      (r) =>
        r.height >= 44 &&
        r.left >= r.parentLeft &&
        r.right <= r.parentRight + 1,
    ),
    "all quick filters fit the mobile viewport",
  );
  await router.getByRole("button", { name: "Load models" }).click();
  await router.locator('[data-state="success"]').waitFor();
  await dialog.getByLabel("Filter by provider").selectOption("openrouter");
  const price = dialog.getByLabel("Filter by text token price");
  await price.selectOption("zero");
  assert.deepEqual(
    await router.locator(".model-option strong").allTextContents(),
    ["Zero"],
  );
  await dialog.getByLabel("Filter by capability").selectOption("both");
  assert.equal(await router.locator(".model-option").count(), 1);
  await price.selectOption("paid");
  await dialog
    .getByRole("button", { name: "Clear search and filters" })
    .waitFor();
  await dialog.getByLabel("Filter by capability").selectOption("all");
  assert.deepEqual(
    await router.locator(".model-option strong").allTextContents(),
    ["Paid"],
  );
  assert.match(await router.locator(".model-price").innerText(), /\$1.*\$2/);
  await price.selectOption("unknown");
  assert.deepEqual(
    await router.locator(".model-option strong").allTextContents(),
    ["Unknown"],
  );
  await price.selectOption("zero");
  const star = router.getByRole("button", {
    name: "Add Zero · OpenRouter to favorites",
  });
  await star.click();
  assert.equal(
    await router
      .getByRole("button", { name: "Remove Zero · OpenRouter from favorites" })
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(
    await router
      .getByRole("button", { name: "Remove Zero · OpenRouter from favorites" })
      .evaluate((el) => getComputedStyle(el).borderTopWidth),
    "2px",
    "favorite remains distinct in forced colors",
  );
  await page.emulateMedia({ forcedColors: "none" });
  const model = router.locator(".model-option").filter({ hasText: "Zero" });
  await model.click();
  await trigger.click();
  await dialog.getByRole("searchbox").fill("vendor/zero");
  await router.locator(".model-option").filter({ hasText: "Zero" }).click();
  await page.waitForFunction(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("luma-chat");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("settings", "readonly");
          const read = tx.objectStore("settings").get("settings");
          tx.oncomplete = () => {
            const s = read.result;
            db.close();
            resolve(
              s?.favoriteModels?.some(
                (x) => x.provider === "openrouter" && x.id === "vendor/zero",
              ) &&
                s?.modelSelections?.some(
                  (x) =>
                    x.provider === "lmstudio" &&
                    x.id === "local" &&
                    x.count === 3,
                ) &&
                !s?.modelSelections?.some(
                  (x) => x.provider === "openrouter" && x.id === "vendor/zero",
                ),
            );
          };
        };
      }),
  );
  await page.reload();
  await trigger.click();
  await dialog.getByRole("heading", { name: "Favorite models" }).waitFor();
  await dialog.getByRole("heading", { name: "Frequently used" }).waitFor();
  assert.match(
    await dialog.locator(".model-quick-lists").innerText(),
    /reply attempts started on this device/,
  );
  await dialog.getByRole("button", { name: "Favorites", exact: true }).click();
  const saved = router.locator(".model-option").filter({ hasText: "zero" });
  await saved.waitFor();
  assert.equal(
    await router.locator(".model-price").count(),
    0,
    "unloaded catalog data is not invented after reload",
  );
  await router
    .getByRole("button", { name: "Remove zero · OpenRouter from favorites" })
    .click();
  await dialog
    .getByRole("button", { name: "Clear search and filters" })
    .waitFor();
  await dialog
    .getByText("No favorite models match. Adjust filters or star a model.")
    .waitFor();
  console.log(
    "PASS: mobile model filters, honest price categories, favorites and frequently used persistence",
  );
} finally {
  await browser.close();
}
