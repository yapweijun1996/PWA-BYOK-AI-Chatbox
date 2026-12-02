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
    hasTouch: true,
  });
  const requests = [];
  let catalogFails = false;
  await page.route("https://openrouter.ai/api/v1/**", async (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (route.request().url().endsWith("/models") && catalogFails)
      return route.fulfill({
        status: 429,
        headers,
        json: {
          error: {
            code: 429,
            metadata: { error_type: "rate_limit_exceeded", raw: "secret catalog details" },
            message: "secret catalog details",
          },
        },
      });
    if (route.request().url().endsWith("/models"))
      return route.fulfill({
        headers,
        json: {
          data: [{ id: "vendor/original" }, { id: "vendor/alternative" }],
        },
      });
    requests.push(route.request().postDataJSON());
    if (requests.length === 1)
      return route.fulfill({
        status: 400,
        headers,
        json: {
          error: {
            code: "context_length_exceeded",
            message: "secret original provider text",
          },
        },
      });
    const events =
      requests.length === 2
        ? [
            {
              choices: [
                { delta: { content: "Recovered" }, finish_reason: "stop" },
              ],
            },
          ]
        : [
            {
              choices: [{ delta: { content: "Partial answer" }, error: {
                code: 403,
                metadata: { error_type: "content_policy_violation", raw: "secret quota details" },
                message: "secret quota details",
              } }],
            },
          ];
    return route.fulfill({
      headers: { ...headers, "Content-Type": "text/event-stream" },
      body:
        events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") +
        (requests.length === 2 ? "data: [DONE]\n\n" : ""),
    });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "OpenRouter", exact: true }).click();
  await page.getByLabel("Model ID").fill("vendor/original");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByPlaceholder("Enter API key or token").fill("test-only-key");
  const device = page.getByLabel("Save encrypted on this device");
  if (await device.isChecked()) await device.uncheck();
  await page.getByRole("button", { name: "Use key", exact: true }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("First question");
  await page.getByRole("button", { name: "Send message" }).click();
  const first = page.locator(".message.assistant").last();
  await first
    .getByText(
      "The conversation exceeds the model's context limit. Start a new chat or shorten the input, then retry.",
    )
    .waitFor();
  await first
    .getByText("Shorten the input or start a new chat before retrying.")
    .waitFor();
  assert.equal(
    await first.getByText("secret original provider text").count(),
    0,
  );
  assert.equal(await first.getByText("Partial response preserved.").count(), 0);
  const action = first.getByRole("button", { name: "Choose model for retry" });
  await action.click();
  const retry = page.getByRole("dialog", { name: "Retry reply?" });
  await retry.getByRole("button", { name: "Choose another model" }).click();
  const selector = page.getByRole("dialog", {
    name: "Choose model",
    exact: true,
  });
  await selector
    .getByRole("region", { name: "OpenRouter" })
    .getByRole("button", { name: "Load models" })
    .click();
  await selector
    .locator(".model-option")
    .filter({ hasText: "vendor/alternative" })
    .click();
  assert.equal(
    requests.length,
    1,
    "opening and changing the retry model does not send a request",
  );
  await retry.getByRole("button", { name: "Retry reply", exact: true }).click();
  await page.getByText("Recovered", { exact: true }).waitFor();
  assert.equal(requests[1].model, "vendor/alternative");
  assert.equal(
    await page.locator(".composer .model-pill").getAttribute("title"),
    "vendor/original",
    "retry does not change the chat's selected model",
  );
  await input.fill("Second question");
  await page.getByRole("button", { name: "Send message" }).click();
  const failed = page.locator(".message.assistant").last();
  await failed.getByText("Partial answer", { exact: true }).waitFor();
  await failed
    .getByText(
      "The provider blocked the request due to its content policy.",
    )
    .waitFor();
  await failed
    .getByText(
      "Review the provider's content policy and your input before retrying.",
    )
    .waitFor();
  await failed.getByText("Partial response preserved.").waitFor();
  await failed.getByText("Saved locally", { exact: true }).waitFor();
  assert.equal(await failed.getByText("secret quota details").count(), 0);
  assert.equal(
    await failed.getByText("Earlier versions remain available.").count(),
    0,
  );
  assert.equal(
    await failed.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "recovery details fit a narrow viewport",
  );
  catalogFails = true;
  await page.locator(".composer .model-pill").click();
  const catalog = page.getByRole("dialog", {
    name: "Choose model",
    exact: true,
  });
  const provider = catalog.getByRole("region", { name: "OpenRouter" });
  await provider.locator(".model-load").click();
  await provider
    .getByText(
      "Rate limit or quota exceeded. Wait or check this provider’s account.",
    )
    .waitFor();
  await provider
    .getByRole("button", { name: "Open settings for OpenRouter" })
    .waitFor();
  assert.equal(await provider.getByText("secret catalog details").count(), 0);
  console.log(
    "PASS: structured HTTP and stream recovery, model retry, preserved partial output and privacy",
  );
} finally {
  await browser.close();
}
