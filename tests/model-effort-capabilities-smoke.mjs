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
    viewport: { width: 390, height: 740 },
    hasTouch: true,
  });
  const requests = [];
  await page.route("https://api.openai.com/v1/**", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "text/event-stream",
      },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "OK" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  const model = page.getByLabel("Model ID"),
    effort = page.getByLabel("Reasoning effort");
  const options = () =>
    effort
      .locator("option:not([disabled])")
      .evaluateAll((rows) => rows.map((row) => row.value));
  await model.fill("gpt-6-luna");
  assert.deepEqual(await options(), [
    "default",
    "none",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  await page
    .getByText("Available levels are based on provider documentation.")
    .waitFor();
  await effort.selectOption("max");
  await model.fill("gpt-6.2-sol");
  assert.equal((await options()).includes("none"), false);
  await page
    .getByText(
      "Known restrictions are based on provider documentation; other levels are not verified.",
    )
    .waitFor();
  await model.fill("gpt-6-luna-unknown-snapshot");
  assert.ok((await options()).includes("minimal"));
  await page
    .getByText("Supported levels are not verified for this model.")
    .waitFor();
  await page.getByRole("button", { name: "Gemini", exact: true }).click();
  await model.fill("gemini-3-pro-preview");
  assert.deepEqual(await options(), ["default", "low", "high"]);
  await model.fill("gemini-3-flash-preview");
  assert.deepEqual(await options(), [
    "default",
    "minimal",
    "low",
    "medium",
    "high",
  ]);
  await page.getByRole("button", { name: "Anthropic", exact: true }).click();
  await model.fill("claude-sonnet-4-6");
  assert.deepEqual(await options(), [
    "default",
    "low",
    "medium",
    "high",
    "max",
  ]);
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  await model.fill("gpt-6.1-sol");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await waitForSavedSettings(page, { provider: "openai" });
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("luma-chat");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result,
            tx = db.transaction("settings", "readwrite"),
            store = tx.objectStore("settings"),
            get = store.get("settings");
          get.onsuccess = () => {
            const value = get.result;
            value.providers.openai.model = "gpt-6.1-sol";
            value.providers.openai.reasoningEfforts = { "gpt-6.1-sol": "none" };
            store.put(value, "settings");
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
  await page.locator(".topbar-more summary").click();
  await page
    .locator(".topbar-more")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  assert.equal(await effort.inputValue(), "none");
  assert.equal(await effort.getAttribute("aria-invalid"), "true");
  assert.equal(await effort.locator('option[value="none"]').isDisabled(), true);
  await page
    .getByText(
      "Selected reasoning effort is not supported by this model. Choose a supported level or Model default.",
    )
    .waitFor();
  await page.getByPlaceholder("Enter API key or token").fill("test-only-key");
  const save = page.getByLabel("Save encrypted on this device");
  if (await save.isChecked()) await save.uncheck();
  await page.getByRole("button", { name: "Use key", exact: true }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  const composer = page.locator(".composer"),
    composerEffort = composer.getByLabel("Reasoning effort");
  assert.equal(await composerEffort.inputValue(), "none");
  assert.equal(await composerEffort.getAttribute("aria-invalid"), "true");
  await composer
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Hi");
  assert.equal(
    await composer.getByRole("button", { name: "Send message" }).isDisabled(),
    true,
  );
  assert.equal(
    requests.length,
    0,
    "invalid saved effort does not reach the provider",
  );
  await composerEffort.selectOption("max");
  await composer.getByRole("button", { name: "Send message" }).click();
  await page.getByText("OK", { exact: true }).waitFor();
  assert.equal(requests[0].model, "gpt-6.1-sol");
  assert.equal(requests[0].reasoning_effort, "max");
  console.log(
    "PASS: documented and unknown model efforts, saved invalid values, mobile composer guard and request",
  );
} finally {
  await browser.close();
}
