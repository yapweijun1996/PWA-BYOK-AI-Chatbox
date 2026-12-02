import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import Color from "colorjs.io";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 1440, height: 900 },
  });
  let calls = 0,
    failing = false;
  const probes = [];
  await page.route("https://openrouter.ai/api/v1/chat/completions", (route) => {
    probes.push(route.request().postDataJSON());
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "text/event-stream" },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "OK" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.route("https://openrouter.ai/api/v1/models", (route) => {
    calls++;
    return failing
      ? route.fulfill({ status: 500, body: "failure" })
      : route.fulfill({
          headers: { "Access-Control-Allow-Origin": "*" },
          json: {
            data: [
              {
                id: "vendor/vision",
                name: "Vision Reasoner",
                supported_parameters: ["reasoning", "tools"],
                architecture: { input_modalities: ["text", "image"] },
              },
              { id: "vendor/other", name: "Other" },
            ],
          },
        });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "OpenRouter", exact: true }).click();
  const card = page.locator(".provider-card");
  await card.getByText("Setup needed", { exact: true }).waitFor();
  assert.ok(
    await card
      .locator(".provider-connection")
      .evaluate(
        (el) =>
          el.compareDocumentPosition(
            document.querySelector(".provider-model-section"),
          ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
  );
  const model = card.getByLabel("Model ID");
  await model.fill("manual/custom");
  const key = card.getByPlaceholder("Enter API key or token");
  assert.equal(await key.getAttribute("type"), "password");
  await key.fill("test-key");
  await card
    .getByText("Key entry is not applied until you select Use key.")
    .waitFor();
  const device = card.getByLabel("Save encrypted on this device");
  if (await device.isChecked()) await device.uncheck();
  await card.getByRole("button", { name: "Use key" }).click();
  await card.getByRole("button", { name: "Remove session key" }).waitFor();
  await card
    .getByText("Provider connection not checked", { exact: true })
    .waitFor();
  const picker = card.locator(".settings-model-picker");
  await picker.locator("summary").click();
  await picker.getByRole("button", { name: /Vision Reasoner/ }).waitFor();
  assert.equal(
    calls,
    1,
    "opening the picker discovers models once using the active credential",
  );
  await card
    .getByText("Model list reachable; chat not checked", { exact: true })
    .waitFor();
  await picker.getByRole("searchbox", { name: "Search models" }).fill("vision");
  assert.equal(
    await picker.locator(".settings-model-results button").count(),
    1,
  );
  await picker.getByRole("button", { name: /Vision Reasoner/ }).click();
  assert.equal(await model.inputValue(), "vendor/vision");
  await card
    .getByText(
      "Reasoning is listed in provider metadata; supported effort levels may vary.",
    )
    .waitFor();
  await card.getByText(/Tool calling is listed in provider metadata/).waitFor();
  assert.equal(
    await card.getByLabel("This model supports image input").isChecked(),
    true,
  );
  await card.getByRole("button", { name: "Test connection", exact: true }).evaluate(el => { el.click(); el.click(); });
  const diagnostic = card.locator(".provider-diagnostic");
  await diagnostic.getByText("The model catalog responded. Chat access is not verified.").waitFor();
  assert.equal(calls, 2, "duplicate connection clicks issue one catalog request");
  assert.equal(probes.length, 0, "catalog check does not send a model request");
  await card.getByText("Testing model access sends a short message and may incur provider charges.").waitFor();
  await card.getByRole("button", { name: "Test model access", exact: true }).evaluate(el => { el.click(); el.click(); });
  await card.getByText("Last provider request succeeded", { exact: true }).waitFor();
  await diagnostic.getByText("The model returned a reply during this test.").waitFor();
  assert.equal(probes.length, 1, "duplicate clicks run only one probe");
  assert.equal(probes[0].model, "vendor/vision");
  assert.deepEqual(probes[0].messages.map(message => message.content), ["Reply OK."], "the probe does not send conversation history");
  failing = true;
  await card.getByRole("button", { name: "Test connection" }).click();
  await card
    .getByText("Last provider request failed", { exact: true })
    .waitFor();
  await diagnostic.getByText("Provider returned HTTP 500.").waitFor();
  await diagnostic.getByText("Wait a moment before retrying; the provider may be temporarily unavailable.").waitFor();
  assert.equal(await diagnostic.getByText("failure").count(), 0, "upstream body is never shown");
  for (const theme of ["light", "dark"]) {
    const colors = await card.locator(".provider-connection-status").evaluate((element, value) => {
      document.documentElement.dataset.theme = value;
      const style = getComputedStyle(element);
      return { color: style.color, background: style.backgroundColor };
    }, theme);
    assert.ok(new Color(colors.color).contrast(new Color(colors.background), "WCAG21") >= 4.5, `${theme}: status text contrast`);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    true,
    "mobile page has no horizontal overflow",
  );
  assert.equal(
    await page
      .locator(".provider-card")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
    "mobile provider card fits",
  );
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  assert.equal(await page.locator(".provider-diagnostic").count(), 0, "diagnostic is cleared when changing provider");
  await page.getByRole("button", { name: "OpenRouter", exact: true }).click();
  await card.getByRole("button", { name: "Remove session key" }).click();
  await card.getByText("Setup needed", { exact: true }).waitFor();
  console.log(
    "PASS: provider settings layout, truthful status, credential lifecycle, discovery, capabilities and mobile viewport",
  );
} finally {
  await browser.close();
}
