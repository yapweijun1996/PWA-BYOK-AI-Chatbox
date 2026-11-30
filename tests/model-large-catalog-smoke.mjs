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
    viewport: { width: 320, height: 844 },
  });
  let localLoads = 0,
    routerLoads = 0;
  await page.route("http://localhost:1234/v1/models", async (route) => {
    localLoads++;
    const data = Array.from({ length: localLoads === 1 ? 5000 : 2 }, (_, index) => ({
      id: `vendor/model-${String(index).padStart(4, "0")}`,
      name: `Model ${index}`,
    }));
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { data },
    });
  });
  await page.route("https://openrouter.ai/api/v1/models", async (route) => {
    routerLoads++;
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        data: [
          {
            id: "vendor/known",
            name: "Known",
            architecture: { input_modalities: ["text", "image"] },
            supported_parameters: ["reasoning"],
          },
          { id: "vendor/unknown", name: "Unknown" },
        ],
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
  const guide = dialog.locator(".model-capability-guide");
  await guide.locator("summary").click();
  await guide
    .getByText(
      "Capability labels come from provider metadata. Missing labels mean unknown, not unsupported. Availability and cost may vary.",
    )
    .waitFor();
  await guide
    .getByText(
      "Image input means the provider lists image support. Reasoning means the provider lists reasoning support; output and controls may differ.",
    )
    .waitFor();
  const router = dialog.getByRole("region", { name: "OpenRouter" });
  await router
    .getByRole("button", { name: "Load models · OpenRouter" })
    .click();
  const known = router.getByRole("button", { name: /Known · vendor\/known/ });
  await known.waitFor();
  assert.equal(await known.locator(".model-capability-chip").count(), 2);
  const capabilityIds = await known.getAttribute("aria-describedby");
  const capabilities = await page.evaluate(
    (ids) =>
      ids
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" "),
    capabilityIds,
  );
  assert.match(capabilities, /Image input/);
  assert.match(capabilities, /Reasoning/);
  assert.equal(
    await router
      .getByRole("button", { name: /Unknown · vendor\/unknown/ })
      .locator(".model-capability-chip")
      .count(),
    0,
  );
  assert.equal(routerLoads, 1);
  const local = dialog.getByRole("region", { name: "LM Studio" });
  await local.getByRole("button", { name: "Load models · LM Studio" }).click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "Loaded 5000 models for LM Studio." })
    .waitFor();
  assert.equal(await local.locator(".model-option").count(), 30);
  for (let count = 60; count <= 150; count += 30) {
    await local
      .getByRole("button", { name: "Show more models · LM Studio" })
      .click();
    assert.equal(await local.locator(".model-option").count(), count);
  }
  assert.equal(
    await local
      .getByRole("button", { name: "Show more models · LM Studio" })
      .count(),
    0,
    "expanded DOM is capped",
  );
  assert.equal(
    await local.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
    true,
    "pagination fits the mobile width",
  );
  await local.getByRole("button", { name: "Next models · LM Studio" }).click();
  await local.getByText("Showing models 151–180 of 5001.").waitFor();
  for (const button of await local.locator(".model-pagination button").all())
    assert.ok(
      (await button.boundingBox()).height >= 44,
      "pagination controls remain touch sized",
    );
  assert.equal(await local.locator(".model-option").count(), 30);
  assert.equal(
    await local
      .locator(".model-option")
      .first()
      .evaluate((el) => el === document.activeElement),
    true,
    "next page focuses its first model",
  );
  await local
    .getByRole("button", { name: "Previous models · LM Studio" })
    .click();
  assert.equal(
    await local.locator(".model-option").count(),
    150,
    "previous page restores its expanded window",
  );
  assert.equal(
    await local
      .locator(".model-option")
      .first()
      .evaluate((el) => el === document.activeElement),
    true,
  );
  await dialog.getByRole("button", { name: "Close model selector" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.querySelectorAll(".model-dialog .model-option").length === 0,
  );
  assert.equal(
    await page.locator(".model-dialog .model-option").count(),
    0,
    "closed selector does not retain model rows",
  );
  await trigger.click();
  const search = dialog.getByRole("searchbox", { name: "Search models" });
  await search.fill("vendor model-4999");
  const last = local.locator(".model-option").filter({ hasText: /Model 4999/ });
  await last.waitFor();
  assert.equal(await local.locator(".model-option").count(), 1);
  assert.equal(localLoads, 1, "reopening and searching use the cached catalog");
  await last.click();
  assert.match(await trigger.getAttribute("title"), /model-4999/);
  await trigger.click();
  await local.getByRole("button", { name: "Next models · LM Studio" }).click();
  await local.getByText("Showing models 31–60 of 5000.").waitFor();
  await local.getByRole("button", { name: "Load models · LM Studio" }).click();
  await dialog.getByRole("status").filter({ hasText: "Loaded 2 models for LM Studio." }).waitFor();
  assert.equal(await local.locator(".model-option").count(), 3, "reloading a shorter catalog resets pagination");
  assert.equal(await local.locator(".model-page-range").count(), 0);
  assert.equal(await local.getByRole("button", { name: "Previous models · LM Studio" }).count(), 0);
  console.log(
    "PASS: capability provenance, bounded large catalog paging and lazy selector",
  );
} finally {
  await browser.close();
}
