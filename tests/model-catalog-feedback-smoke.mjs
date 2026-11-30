import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ["--no-sandbox"],
});
let release = () => {};
try {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 320, height: 750 },
    reducedMotion: "reduce",
  });
  let requests = 0;
  await page.route("http://localhost:1234/v1/models", async (route) => {
    requests++;
    const attempt = requests;
    if (attempt === 1 || attempt === 4)
      await new Promise((resolve) => {
        release = resolve;
      });
    if (attempt === 2)
      return route.fulfill({
        status: 503,
        headers: { "Access-Control-Allow-Origin": "*" },
        body: "secret provider response",
      });
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        data:
          attempt === 3 ? [] : [{ id: "example-one" }, { id: "example-two" }],
      },
    });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("main-model");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  const trigger = page.locator(".composer .model-pill");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Choose model" });
  const region = dialog.getByRole("region", { name: "LM Studio" });
  const load = region.locator(".model-load");
  await load.click();
  await region.locator('[data-state="loading"]').waitFor();
  assert.equal(await region.getAttribute("aria-busy"), "true");
  assert.match(
    await region.locator('[data-state="loading"]').innerText(),
    /Existing models remain available/,
  );
  assert.equal(
    await region
      .locator(".model-load-spinner")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  assert.ok(await load.getAttribute("aria-describedby"));
  await load.evaluate((el) => el.click());
  assert.equal(requests, 1, "repeated activation does not duplicate request");
  await dialog.getByRole("searchbox").fill("example");
  release();
  await region.locator('[data-state="success"]').waitFor();
  assert.match(
    await region.locator('[data-state="success"]').innerText(),
    /Received 2 models/,
  );
  assert.equal(await dialog.getByRole("searchbox").inputValue(), "example");
  await dialog.getByRole("searchbox").fill("");
  await load.click();
  await region.locator('[data-state="error"]').waitFor();
  assert.match(
    await region.locator('[data-state="error"]').innerText(),
    /existing list was not changed/i,
  );
  assert.doesNotMatch(await dialog.innerText(), /secret provider response/);
  assert.equal(
    await region
      .locator(".model-option")
      .filter({ hasText: "example-one" })
      .count(),
    1,
  );
  assert.match(await load.getAttribute("aria-label"), /Retry loading/);
  await load.click();
  await region.locator('[data-state="empty"]').waitFor();
  assert.match(
    await region.locator('[data-state="empty"]').innerText(),
    /No models were listed/,
  );
  assert.equal(
    await region
      .locator(".model-option")
      .filter({ hasText: "main-model" })
      .count(),
    1,
  );
  await load.click();
  await region.locator('[data-state="loading"]').waitFor();
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await trigger.click();
  await region.locator('[data-state="loading"]').waitFor();
  release();
  await region.locator('[data-state="success"]').waitFor();
  assert.equal(requests, 4);
  const overflow = await dialog.evaluate(
    (el) => el.scrollWidth > el.clientWidth,
  );
  assert.equal(overflow, false, "feedback fits narrow viewport");
  console.log(
    "PASS: model catalog loading, errors, empty results, retry, reopened dialog and reduced motion",
  );
} finally {
  release();
  await browser.close();
}
