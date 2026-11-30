import { performance } from "node:perf_hooks";
import { chromium } from "playwright-core";
import { chromePath } from "../tests/browser-launch.mjs";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:55177/";
const count = Number(process.env.MODEL_COUNT || 10000);
const repetitions = Number(process.env.REPETITIONS || 3);
if (
  !Number.isInteger(count) ||
  count < 300 ||
  !Number.isInteger(repetitions) ||
  repetitions < 1
)
  throw new Error("Invalid benchmark size or repetitions");
const data = Array.from({ length: count }, (_, index) => ({
  id: `vendor/model-${String(index).padStart(5, "0")}`,
  name: `Synthetic model ${index}`,
}));
const samples = [];
for (let run = 0; run < repetitions; run++) {
  const browser = await chromium.launch({
    executablePath: chromePath(),
    headless: true,
    args: ["--no-sandbox", "--js-flags=--expose-gc"],
  });
  try {
    const page = await browser.newPage({
      locale: "en-US",
      viewport: { width: 1280, height: 800 },
    });
    await page.route("http://localhost:1234/v1/models", (route) =>
      route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { data },
      }),
    );
    await page.goto(base);
    await page.getByRole("button", { name: "Start a new chat" }).click();
    await page.getByRole("button", { name: "Configure a provider" }).click();
    await page.getByRole("button", { name: "LM Studio", exact: true }).click();
    await page.getByLabel("Model ID").fill("main-model");
    await page.getByRole("button", { name: "Set as default provider" }).click();
    await page.getByRole("button", { name: "Back to chat" }).click();
    const trigger = page.locator(".composer .model-pill");
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Choose model" });
    const local = dialog.getByRole("region", { name: "LM Studio" });
    const startLoad = performance.now();
    await local
      .getByRole("button", { name: "Load models · LM Studio" })
      .click();
    await dialog
      .getByRole("status")
      .filter({ hasText: `Loaded ${count} models for LM Studio.` })
      .waitFor();
    const loadMs = performance.now() - startLoad;
    const search = dialog.getByRole("searchbox", { name: "Search models" });
    const timings = [];
    for (const query of [
      "vendor model-099",
      "synthetic model 100",
      "vendor model-000",
      "synthetic model 500",
      "vendor model-099",
      "synthetic model 100",
    ]) {
      const start = performance.now();
      await search.fill(query);
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      timings.push(performance.now() - start);
    }
    await search.fill("");
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    let expansions = 0;
    for (; expansions < 9; expansions++) {
      const more = local.getByRole("button", {
        name: "Show more models · LM Studio",
      });
      if (!(await more.count())) break;
      await more.click();
    }
    const openRows = await local.locator(".model-option").count();
    const openDescendants = await dialog
      .locator(".model-results")
      .evaluate((el) => el.querySelectorAll("*").length);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("HeapProfiler.collectGarbage");
    const heapOpen = (await cdp.send("Runtime.getHeapUsage")).usedSize;
    await dialog.getByRole("button", { name: "Close model selector" }).click();
    await dialog.waitFor({ state: "hidden" });
    await cdp.send("HeapProfiler.collectGarbage");
    const heapClosed = (await cdp.send("Runtime.getHeapUsage")).usedSize;
    const closedRows = await page
      .locator(".model-dialog .model-option")
      .count();
    const openStart = performance.now();
    await trigger.click();
    await dialog.waitFor();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const reopenMs = performance.now() - openStart;
    samples.push({
      run: run + 1,
      loadMs,
      searchMs: timings,
      expansions,
      openRows,
      openDescendants,
      heapOpen,
      heapClosed,
      closedRows,
      reopenMs,
    });
    await cdp.detach();
  } finally {
    await browser.close();
  }
}
console.log(
  JSON.stringify({
    benchmark: "model-catalog",
    modelCount: count,
    repetitions,
    base,
    node: process.version,
    samples,
  }),
);
