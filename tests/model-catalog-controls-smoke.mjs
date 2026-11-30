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
    viewport: { width: 320, height: 740 },
  });
  let calls = 0;
  await page.route("https://openrouter.ai/api/v1/models", async (route) => {
    calls++;
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (calls >= 2)
      return route.fulfill({
        status: 401,
        headers,
        body: "private provider error",
      });
    const data = Array.from({ length: 5000 }, (_, i) => ({
      id: `vendor/model-${String(i).padStart(4, "0")}`,
      architecture: { input_modalities: i % 2 ? ["text"] : ["text", "image"] },
      supported_parameters: i % 3 ? [] : ["reasoning"],
    }));
    return route.fulfill({ headers, json: { data } });
  });
  await page.route(
    "http://localhost:1234/v1/chat/completions",
    async (route) => {
      return route.fulfill({
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "text/event-stream",
        },
        body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Test reply" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      });
    },
  );
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("main-model");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.locator(".composer .model-pill").click();
  const dialog = page.getByRole("dialog", { name: "Choose model" });
  const router = dialog.getByRole("region", { name: "OpenRouter" });
  await router.getByRole("button", { name: "Load models" }).click();
  await router.locator('[data-state="success"]').waitFor();
  const cache = await router.locator(".model-cache-info").innerText();
  assert.match(cache, /Catalog updated/);
  assert.match(cache, /cached until page reload/i);
  assert.match(cache, /30 minutes/);
  await page.evaluate(() => {
    window.__testOriginalDateNow = Date.now;
    Date.now = () => window.__testOriginalDateNow() + 31 * 60_000;
  });
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await page.locator(".composer .model-pill").click();
  await router
    .getByText("Refresh recommended after 30 minutes.", { exact: false })
    .waitFor();
  await page.evaluate(() => {
    Date.now = window.__testOriginalDateNow;
    delete window.__testOriginalDateNow;
  });
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await page.locator(".composer .model-pill").click();
  for (const select of await dialog.locator(".model-filters select").all()) {
    assert.ok(
      (await select.boundingBox()).height >= 44,
      "filter controls meet touch target size",
    );
  }
  await dialog.getByLabel("Filter by provider").selectOption("openrouter");
  await dialog.getByLabel("Filter by capability").selectOption("vision");
  await dialog.getByRole("searchbox").fill("vendor model-000");
  assert.equal(await router.locator(".model-option").count(), 5);
  assert.equal(await dialog.locator(".model-results section").count(), 1);
  await dialog
    .getByText(
      "Only models with this capability listed are shown; missing information means unknown.",
    )
    .waitFor();
  await dialog.getByLabel("Filter by capability").selectOption("reasoning");
  assert.equal(await router.locator(".model-option").count(), 4);
  await dialog.getByRole("searchbox").fill("no-such-model");
  await dialog
    .getByRole("button", { name: "Clear search and filters" })
    .click();
  assert.equal(await dialog.getByRole("searchbox").inputValue(), "");
  assert.equal(
    await dialog.getByLabel("Filter by provider").inputValue(),
    "all",
  );
  assert.equal(
    await dialog.getByLabel("Filter by capability").inputValue(),
    "all",
  );
  assert.equal(
    await dialog
      .getByRole("searchbox")
      .evaluate((el) => document.activeElement === el),
    true,
  );
  assert.equal(
    await router.locator(".model-option").count(),
    30,
    "large lists remain windowed",
  );
  await router.getByRole("button", { name: "Load models" }).click();
  await router.locator('[data-state="error"]').waitFor();
  assert.equal(
    await router.locator(".model-cache-info").innerText(),
    cache,
    "failure keeps the prior cache timestamp",
  );
  assert.equal(
    await router.locator(".model-option").count(),
    30,
    "failure preserves the catalog",
  );
  assert.doesNotMatch(await dialog.innerText(), /private provider error/);
  await router
    .getByRole("button", { name: "Open settings for OpenRouter" })
    .click();
  await page
    .getByRole("heading", { name: "OpenRouter", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.locator(".composer .model-pill").click();
  await dialog
    .getByRole("region", { name: "OpenRouter" })
    .locator(".model-cache-info")
    .waitFor();
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Hello");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByText("Test reply", { exact: true }).waitFor();
  await page.getByText("Saved locally", { exact: true }).last().waitFor();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  const retry = page.getByRole("dialog", { name: "Retry reply?" });
  await retry.getByRole("button", { name: "Choose another model" }).click();
  await router.getByRole("button", { name: "Load models" }).click();
  await router.locator('[data-state="error"]').waitFor();
  await router
    .getByRole("button", { name: "Open settings for OpenRouter" })
    .click();
  await page
    .getByRole("heading", { name: "OpenRouter", exact: true })
    .waitFor();
  assert.equal(
    await retry.isVisible(),
    false,
    "nested retry dialog closes before provider settings",
  );
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.reload();
  await page.locator(".composer .model-pill").click();
  assert.equal(
    await dialog.locator(".model-cache-info").count(),
    0,
    "memory cache is cleared on reload",
  );
  console.log(
    "PASS: provider recovery, cache timestamp and lifetime, large-catalog filters and empty-state reset",
  );
} finally {
  await browser.close();
}
