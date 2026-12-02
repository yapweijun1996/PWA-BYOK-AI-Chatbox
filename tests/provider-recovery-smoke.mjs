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
    viewport: { width: 390, height: 844 },
  });
  const statuses = [400, 413, 408, 501];
  let requests = 0;
  await page.route(
    "http://localhost:1234/v1/chat/completions",
    async (route) => {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
      };
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      await route.fulfill({
        status: statuses[requests++],
        headers,
        body: "private upstream diagnostic",
      });
    },
  );
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("recovery-test");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  const checks = [
    [
      400,
      "Check the provider, model and request settings, or choose another model.",
      true,
    ],
    [413, "Shorten the input or start a new chat before retrying.", false],
    [
      408,
      "The response may have timed out or been interrupted. Check the connection before retrying.",
      false,
    ],
    [
      501,
      "Check the provider, model and request settings, or choose another model.",
      true,
    ],
  ];
  for (const [status, guidance, settings] of checks) {
    await input.fill(`Test ${status}`);
    await page.getByRole("button", { name: "Send message" }).click();
    const response = page.locator(".message.assistant").last();
    await response
      .getByText(status === 413 ? "The request exceeds the provider's size limit. Shorten the input or remove attachments." : status === 408 ? "The provider timed out while processing the request." : `Provider returned HTTP ${status}.`, { exact: true })
      .waitFor();
    await response.getByText(guidance, { exact: true }).waitFor();
    await response.getByText("Saved locally", { exact: true }).waitFor();
    assert.equal(
      await response
        .getByRole("button", { name: "Open provider settings", exact: true })
        .count(),
      settings ? 1 : 0,
    );
    assert.equal(
      await response.getByText("private upstream diagnostic").count(),
      0,
    );
    if (status === 400) {
      await response
        .getByRole("button", { name: "Open provider settings", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "LM Studio", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Back to chat" }).click();
    }
  }
  assert.equal(requests, checks.length);
  console.log(
    "PASS: provider status recovery guidance, settings navigation and sanitized errors",
  );
} finally {
  await browser.close();
}
