import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 740 }, hasTouch: true });
  let localRequests = 0, cloudRequests = 0, cloudFails = true;
  await page.route("http://localhost:1234/v1/models", async route => { localRequests++; await route.abort("failed"); });
  await page.route("https://api.openai.com/v1/models", async route => {
    cloudRequests++;
    if (cloudFails) return route.abort("failed");
    return route.fulfill({ status: 403, headers: { "Access-Control-Allow-Origin": "*" }, body: "private response" });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  const card = page.locator(".provider-card");
  await card.getByRole("button", { name: "Test connection", exact: true }).click();
  const local = card.locator(".provider-network-help");
  await local.getByText("Network troubleshooting").waitFor();
  await local.getByText(/browser could not determine the cause/i).waitFor();
  await local.getByText(/localhost refers to the phone/i).waitFor();
  await local.getByText(/HTTPS page may be blocked/i).waitFor();
  assert.equal(localRequests, 1, "diagnostic does not retry automatically");
  assert.equal(await local.getByText(/preflight requests/).count(), 0);
  assert.equal(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, "mobile guidance fits without horizontal overflow");
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  assert.equal(await page.locator(".provider-network-help").count(), 0);
  await card.getByPlaceholder("Enter API key or token").fill("test-only-secret");
  await card.getByRole("button", { name: "Test connection", exact: true }).click();
  const cloud = card.locator(".provider-network-help");
  await cloud.getByText(/CORS preflight requests/).waitFor();
  await cloud.getByText(/retrying may incur charges/).waitFor();
  assert.equal(cloudRequests, 1);
  assert.equal(await cloud.getByText(/localhost refers to the phone/).count(), 0);
  assert.equal(await card.getByText("test-only-secret").count(), 0);
  cloudFails = false;
  await card.getByRole("button", { name: "Test connection", exact: true }).click();
  await card.locator(".provider-diagnostic").getByText(/403/).waitFor();
  assert.equal(await card.locator(".provider-network-help").count(), 0, "HTTP errors are not presented as network or CORS failures");
  assert.equal(await card.getByText("private response").count(), 0);
  console.log("PASS: distinct local and cloud network guidance, mobile layout, failure privacy and HTTP classification");
} finally { await browser.close(); }
