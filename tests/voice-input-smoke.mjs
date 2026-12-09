import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
try {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 700 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.voiceTracksStopped = 0;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: () => { window.voiceTracksStopped++; } }] }),
    } });
    window.MediaRecorder = class extends EventTarget {
      static isTypeSupported(type) { return type === "audio/webm;codecs=opus"; }
      constructor(stream, options) { super(); this.mimeType = options.mimeType; this.state = "inactive"; }
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          const data = new Event("dataavailable");
          data.data = new Blob(["fake audio"], { type: this.mimeType });
          this.dispatchEvent(data);
          this.dispatchEvent(new Event("stop"));
        });
      }
    };
  });
  const requests = [];
  await page.route("https://api.openai.com/v1/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
    requests.push({ url: route.request().url(), auth: route.request().headers().authorization, body: route.request().postData() });
    return route.fulfill({ json: { text: "recognized words" }, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Voice input" }).click();
  await page.getByText("Add or unlock an OpenAI key in Settings → AI providers to use voice input.").waitFor();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  await page.getByPlaceholder("Enter API key or token").fill("test-voice-key");
  await page.getByRole("button", { name: "Use key", exact: true }).click();
  await page.getByText("Key saved on this device.").waitFor();
  await page.getByRole("button", { name: "Back to chat" }).click();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("Draft");
  await page.getByRole("button", { name: "Voice input" }).click();
  await page.getByText("Recording 0:00 / 1:00").waitFor();
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Message"]')?.value === "Draft recognized words");
  await page.waitForFunction(() => { const element = document.querySelector('textarea[aria-label="Message"]'); return element && document.activeElement === element && element.selectionStart === element.value.length; });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://api.openai.com/v1/audio/transcriptions");
  assert.equal(requests[0].auth, "Bearer test-voice-key");
  assert.match(requests[0].body, /gpt-4o-mini-transcribe/);
  assert.equal(await page.locator(".message.user").count(), 0);
  assert.equal(await page.evaluate(() => window.voiceTracksStopped), 1);
  await page.getByRole("button", { name: "Voice input" }).click();
  await page.locator(".voice-bar").getByRole("button", { name: "Cancel" }).click();
  assert.equal(await page.evaluate(() => window.voiceTracksStopped), 2);
  assert.equal(requests.length, 1);
  assert.equal(await input.inputValue(), "Draft recognized words");
  await page.getByRole("button", { name: "Voice input" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  assert.equal(await page.evaluate(() => window.voiceTracksStopped), 3);
  assert.equal(requests.length, 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  console.log("PASS: BYOK voice input appends a reviewed draft without sending");
} finally { await browser.close(); }
