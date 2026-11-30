import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";
import { waitForSavedSettings } from "./browser-storage.mjs";

const content = [
  '```html', '<!doctype html><html><body><h1 id="title">Hello</h1><input id="draft" value="initial"><script>document.querySelector("#title").textContent="Rendered HTML";console.log("HTML log");console.warn("HTML warning");console.error("HTML error");try{parent.document.body.dataset.compromised="yes"}catch(e){document.body.dataset.isolated="yes"}</script></body></html>', '```', '',
  '```html', '<meta http-equiv="refresh" content="0;url=https://preview-network.invalid/refresh"><a href="https://preview-network.invalid/link">External</a><img src="https://preview-network.invalid/image"><script>location.href="https://preview-network.invalid/navigation"</script>', '```', '',
  '```svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="15" fill="red"/></svg>', '```', '',
  '```css', 'h1 { color: rgb(255, 0, 0); }', '```', '',
  '```javascript', 'console.log("JS works", 42, typeof fetch, typeof document); throw new Error("Preview failure");', '```', '',
  '```js', 'for (;;) {}', '```', '',
  '```js', 'for (;;) {}', '```', '',
  '```python', 'print("no preview")', '```',
].join('\n');
const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ["--no-sandbox"] });
async function checkToolbar(panel, description) {
  const layout = await panel.locator(".rich-preview-controls").evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const items = [...el.querySelectorAll("button, select")].map(item => {
      const rect = item.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height, scrollWidth: item.scrollWidth, clientWidth: item.clientWidth };
    });
    return { left: bounds.left, right: bounds.right, width: el.clientWidth, scrollWidth: el.scrollWidth, items };
  });
  assert.ok(layout.scrollWidth <= layout.width + 1, `${description}: toolbar overflows`);
  for (const [index, item] of layout.items.entries()) {
    assert.ok(item.left >= layout.left - 1 && item.right <= layout.right + 1, `${description}: control ${index} is clipped`);
    assert.ok(item.height >= 44, `${description}: control ${index} is too short for touch`);
    assert.ok(item.scrollWidth <= item.clientWidth + 1, `${description}: control ${index} text overflows`);
    for (const other of layout.items.slice(index + 1)) {
      assert.ok(item.right <= other.left + 1 || other.right <= item.left + 1 || item.bottom <= other.top + 1 || other.bottom <= item.top + 1, `${description}: controls overlap`);
    }
  }
}
async function checkNotice(panel, description) {
  const notice = panel.locator(".rich-preview-notice");
  const layout = await notice.evaluate(el => {
    const content = el.querySelector(".rich-preview-notice-content");
    const button = el.querySelector("button");
    const reference = document.getElementById(button.getAttribute("aria-describedby"));
    const contentBox = content.getBoundingClientRect();
    const buttonBox = button.getBoundingClientRect();
    return { width: el.clientWidth, scrollWidth: el.scrollWidth, height: el.clientHeight, scrollHeight: el.scrollHeight, contentBottom: contentBox.bottom, buttonTop: buttonBox.top, buttonHeight: buttonBox.height, described: Boolean(reference && content.contains(reference) && reference.textContent.trim()) };
  });
  assert.ok(layout.scrollWidth <= layout.width + 1 && layout.scrollHeight <= layout.height + 1, `${description}: notice content is clipped`);
  assert.ok(layout.contentBottom <= layout.buttonTop + 1, `${description}: notice action should follow the text`);
  assert.ok(layout.buttonHeight >= 44, `${description}: notice action is too short for touch`);
  assert.ok(layout.described, `${description}: action needs its safety description`);
}
try {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.previewClipboard = text; } }, configurable: true });
    const OriginalWorker = window.Worker;
    window.previewWorkers = { started: 0, terminated: 0 };
    window.Worker = class extends OriginalWorker {
      constructor(url, options) {
        super(url, options);
        if (options?.name === "luma-quickjs") {
          window.previewWorkers.started++;
          const terminate = this.terminate.bind(this);
          this.terminate = () => { window.previewWorkers.terminated++; terminate(); };
          if (window.holdPreviewEvents) {
            let onmessage = null;
            Object.defineProperty(this, "onmessage", { configurable: true, get: () => onmessage, set: (handler) => { onmessage = handler; } });
            this.addEventListener("message", (event) => { if (!window.holdPreviewEvents) onmessage?.call(this, event); });
          }
        }
      }
    };
  });
  let externalRequests = 0;
  await page.route("https://preview-network.invalid/**", async route => { externalRequests++; await route.abort(); });
  await page.route("http://localhost:1234/v1/**", async route => {
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 200, headers: { ...headers, "Content-Type": "text/event-stream" }, body: `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n` });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  await page.getByRole("button", { name: "Configure a provider" }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("preview-test");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Create examples");
  await page.getByRole("button", { name: "Send message" }).click();
  const reply = page.locator(".message.assistant").last();
  await reply.getByText("Saved locally", { exact: true }).waitFor();
  const blocks = reply.locator(".rich-code");
  assert.equal(await blocks.count(), 8);
  assert.equal(await blocks.nth(7).getByRole("button", { name: "Preview", exact: true }).count(), 0);
  assert.equal(await reply.locator("iframe").count(), 0);
  for (let i = 0; i < 7; i++) await blocks.nth(i).getByRole("button", { name: "Preview", exact: true }).click();
  for (const width of [320, 375, 414]) {
    await page.setViewportSize({ width, height: 844 });
    await checkToolbar(blocks.nth(0), `${width}px inline`);
    await checkToolbar(blocks.nth(4), `${width}px JavaScript`);
    await checkNotice(blocks.nth(0), `${width}px static`);
    await checkNotice(blocks.nth(4), `${width}px JavaScript`);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  for (const language of ["ms", "zh-CN", "en"]) {
    await page.locator(".topbar-more summary").click();
    await page.locator(".topbar-more .topbar-menu-select select").first().selectOption(language);
    await page.locator(`html[lang="${language}"]`).waitFor();
    await waitForSavedSettings(page, { language });
    await page.locator(".topbar-more").evaluate(el => { el.open = false; });
    await checkToolbar(blocks.nth(0), `${language} inline`);
    await checkNotice(blocks.nth(0), `${language} inline`);
    await blocks.nth(0).locator(".rich-preview-controls button").last().click();
    const localDialog = page.locator("dialog.rich-preview-dialog");
    await localDialog.waitFor();
    await checkToolbar(localDialog, `${language} full screen`);
    await checkNotice(localDialog, `${language} full screen`);
    await localDialog.locator(".rich-preview-controls button").last().click();
    await localDialog.waitFor({ state: "detached" });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const narrowPanel = blocks.nth(0).locator(".rich-code-preview");
  await narrowPanel.evaluate(el => { el.style.width = "300px"; el.style.boxSizing = "border-box"; });
  await checkToolbar(blocks.nth(0), "narrow panel in desktop viewport");
  await checkNotice(blocks.nth(0), "narrow panel in desktop viewport");
  await narrowPanel.evaluate(el => { el.style.removeProperty("width"); el.style.removeProperty("box-sizing"); });
  await page.setViewportSize({ width: 390, height: 844 });
  const html = blocks.nth(0).frameLocator("iframe");
  await html.locator("#title").getByText("Hello", { exact: true }).waitFor();
  assert.equal(await blocks.nth(0).locator("iframe").getAttribute("sandbox"), "");
  assert.equal(await html.locator("script").count(), 0);
  await html.locator("#draft").fill("temporary input");
  await blocks.nth(0).getByLabel("Preview size").selectOption("desktop");
  await blocks.nth(0).getByText("Pausing resets temporary changes, inputs and scroll position.").waitFor();
  await blocks.nth(0).getByRole("button", { name: "Pause static preview" }).click();
  assert.equal(await blocks.nth(0).locator("iframe").count(), 0);
  await blocks.nth(0).getByText("Static preview paused. Resume to view it again.").waitFor();
  const resume = blocks.nth(0).getByRole("button", { name: "Resume static preview" });
  assert.equal(await resume.evaluate(el => el === document.activeElement), true, "pause moves focus to the recovery action");
  assert.equal(await resume.evaluate(el => !!el.closest(".rich-preview-paused")), true, "resume belongs with the paused state");
  const pausedLayout = await blocks.nth(0).locator(".rich-preview-viewport").evaluate(el => ({ width: el.clientWidth, contentWidth: el.scrollWidth }));
  assert.ok(pausedLayout.contentWidth <= pausedLayout.width + 1, "the recovery action must fit the mobile viewport");
  assert.equal(await blocks.nth(0).getByRole("button", { name: "Enable interactive preview" }).isDisabled(), true);
  const [pausedDownload] = await Promise.all([page.waitForEvent("download"), blocks.nth(0).getByRole("button", { name: "Download static preview" }).click()]);
  const pausedExport = await readFile(await pausedDownload.path(), "utf8");
  assert.match(pausedExport, /id="draft"/);
  assert.doesNotMatch(pausedExport, /<script/i);
  await blocks.nth(0).getByRole("button", { name: "Full screen" }).click();
  const pausedDialog = page.getByRole("dialog", { name: "Code preview" });
  await pausedDialog.getByText("Static preview paused. Resume to view it again.").waitFor();
  assert.equal(await pausedDialog.locator("iframe").count(), 0, "opening the paused view full screen must not restart it");
  await pausedDialog.getByRole("button", { name: "Exit full screen" }).click();
  assert.equal(await blocks.nth(0).locator("iframe").count(), 0);
  await page.context().setOffline(true);
  await blocks.nth(0).getByRole("button", { name: "Resume static preview" }).click();
  assert.equal(await blocks.nth(0).getByRole("button", { name: "Pause static preview" }).evaluate(el => el === document.activeElement), true, "resume restores focus to pause");
  await html.locator("#draft").waitFor();
  assert.equal(await html.locator("#draft").inputValue(), "initial", "resuming starts the static preview from its original source");
  assert.equal(await blocks.nth(0).locator("iframe").getAttribute("sandbox"), "");
  assert.equal(await html.locator("script").count(), 0);
  await blocks.nth(0).getByLabel("Preview size").selectOption("responsive");
  await page.context().setOffline(false);
  const staticDanger = blocks.nth(1).frameLocator("iframe");
  await staticDanger.getByText("External").waitFor();
  assert.equal(await staticDanger.locator("a").getAttribute("href"), null);
  assert.equal(await staticDanger.locator("meta[http-equiv=refresh]").count(), 0);
  assert.equal(await staticDanger.locator("script").count(), 0);
  await blocks.nth(2).frameLocator("iframe").locator("svg circle").waitFor();
  const [staticDownload] = await Promise.all([page.waitForEvent("download"), blocks.nth(2).getByRole("button", { name: "Download static preview" }).click()]);
  assert.equal(staticDownload.suggestedFilename(), "static-preview.html");
  const staticExport = await readFile(await staticDownload.path(), "utf8");
  assert.match(staticExport, /<svg/);
  assert.match(staticExport, /script-src 'none'/);
  assert.doesNotMatch(staticExport, /<script/i);
  assert.equal(await blocks.nth(3).frameLocator("iframe").locator("h1").evaluate(el => getComputedStyle(el).color), "rgb(255, 0, 0)");
  await blocks.nth(0).getByText("Interactive preview can navigate to external sites", { exact: false }).waitFor();
  await blocks.nth(0).getByRole("button", { name: "Enable interactive preview" }).click();
  await html.locator("#title").getByText("Rendered HTML").waitFor();
  await checkNotice(blocks.nth(0), "interactive preview");
  assert.equal(await blocks.nth(0).getByText("Static preview disables scripts and removes external links.", { exact: false }).count(), 0, "interactive mode must not claim that scripts are disabled");
  await blocks.nth(0).getByText("Interactive preview can navigate to external sites", { exact: false }).waitFor();
  assert.equal(await html.locator("body").getAttribute("data-isolated"), "yes");
  assert.equal(await page.locator("body").getAttribute("data-compromised"), null);
  const consolePanel = blocks.nth(0).locator(".rich-preview-console");
  await consolePanel.getByText("HTML log", { exact: false }).waitFor();
  await consolePanel.getByText("Errors: 1").waitFor();
  await consolePanel.getByText("Warnings: 1").waitFor();
  await consolePanel.locator("summary").click();
  assert.equal(await consolePanel.evaluate(el => el.open), false);
  await consolePanel.locator("summary").click();
  await consolePanel.getByRole("button", { name: "Copy console" }).click();
  assert.match(await page.evaluate(() => window.previewClipboard), /\[error\] HTML error/);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error("denied"); }; });
  await consolePanel.getByRole("button", { name: "Copy console" }).click();
  await consolePanel.getByText("Copy unavailable.").waitFor();
  await consolePanel.getByRole("button", { name: "Clear console" }).click();
  await consolePanel.getByText("No console output yet.").waitFor();
  await html.locator("body").evaluate(() => { for (let i = 0; i < 105; i++) console.log("item", i); });
  await consolePanel.getByText("Some console output was omitted because the limit was reached.").waitFor();
  await page.evaluate(() => window.postMessage({ __lumaPreview: 1, level: "error", text: "spoofed parent" }, "*"));
  assert.equal(await consolePanel.getByText("spoofed parent", { exact: false }).count(), 0);
  await blocks.nth(0).getByRole("button", { name: "Stop interactive preview" }).click();
  assert.equal(await blocks.nth(0).locator("iframe").getAttribute("sandbox"), "");
  await blocks.nth(2).getByLabel("Preview size").selectOption("mobile");
  assert.equal(await blocks.nth(2).locator("iframe").evaluate(el => Math.round(el.getBoundingClientRect().width)), 375);
  await blocks.nth(2).getByLabel("Preview size").selectOption("desktop");
  assert.equal(await blocks.nth(2).locator("iframe").evaluate(el => Math.round(el.getBoundingClientRect().width)), 1280);
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.previewClipboard = text; }; });
  for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await blocks.nth(2).getByLabel("Preview size").selectOption("responsive");
    await blocks.nth(2).getByRole("button", { name: "Full screen" }).click();
    const dialog = page.getByRole("dialog", { name: "Code preview" });
    await dialog.waitFor();
    if (viewport.width === 320) await checkToolbar(dialog, "320px full screen");
    const sourcePanel = dialog.locator(".rich-preview-source");
    await sourcePanel.getByText("Source code", { exact: true }).waitFor();
    assert.match(await sourcePanel.locator("pre").innerText(), /<svg/);
    await sourcePanel.getByRole("button", { name: "Copy code" }).click();
    assert.match(await page.evaluate(() => window.previewClipboard), /^<svg/);
    const wrap = sourcePanel.getByRole("button", { name: "Wrap", exact: true });
    const wasWrapped = await wrap.getAttribute("aria-pressed");
    await wrap.click();
    assert.notEqual(await sourcePanel.locator("pre").getAttribute("data-wrap"), wasWrapped);
    await dialog.frameLocator("iframe").locator("body").evaluate(el => { el.dataset.layoutMarker = "preserved"; });
    await dialog.getByRole("button", { name: "Hide code" }).click();
    assert.equal(await sourcePanel.isVisible(), false);
    await dialog.getByRole("button", { name: "Show code" }).click();
    assert.equal(await dialog.frameLocator("iframe").locator("body").getAttribute("data-layout-marker"), "preserved", "toggling code must not reload the preview");
    const separator = dialog.getByRole("separator", { name: "Resize source panel" });
    if (viewport.width >= 768) {
      await separator.focus();
      await page.keyboard.press("Home");
      assert.equal(await separator.getAttribute("aria-valuenow"), "25");
      await page.keyboard.press("ArrowRight");
      assert.equal(await separator.getAttribute("aria-valuenow"), "30");
      const handle = await separator.boundingBox();
      await page.mouse.move(handle.x + handle.width / 2, handle.y + 40);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 + 160, handle.y + 40);
      await page.mouse.up();
      assert.ok(Number(await separator.getAttribute("aria-valuenow")) > 35);
      assert.equal(await dialog.frameLocator("iframe").locator("body").getAttribute("data-layout-marker"), "preserved");
    } else assert.equal(await separator.count(), 0, "stacked layout has no horizontal resize control");
    const metrics = await dialog.evaluate(el => {
      const panel = el.querySelector(".rich-code-preview");
      const canvas = el.querySelector(".rich-preview-viewport");
      const frame = el.querySelector("iframe");
      const controls = el.querySelector(".rich-preview-controls");
      const button = controls.querySelector("button").getBoundingClientRect();
      const select = controls.querySelector("select").getBoundingClientRect();
      const source = el.querySelector(".rich-preview-source").getBoundingClientRect();
      const output = el.querySelector(".rich-preview-output").getBoundingClientRect();
      return { width: el.clientWidth, scrollWidth: el.scrollWidth, panelWidth: panel.clientWidth, panelScroll: panel.scrollWidth, canvasHeight: canvas.clientHeight, frameHeight: frame.getBoundingClientRect().height, button, select, source, output };
    });
    assert.ok(metrics.scrollWidth <= metrics.width + 1 && metrics.panelScroll <= metrics.panelWidth + 1, `${viewport.width}: full screen should not overflow horizontally`);
    assert.ok(metrics.canvasHeight >= 240 && metrics.frameHeight >= 240, `${viewport.width}: preview canvas is too short`);
    assert.ok(metrics.button.right <= viewport.width && metrics.select.right <= viewport.width, `${viewport.width}: controls are clipped`);
    assert.ok(viewport.width < 768 ? metrics.source.bottom <= metrics.output.top : metrics.source.right <= metrics.output.left, `${viewport.width}: code and preview should not overlap`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await blocks.nth(2).getByRole("button", { name: "Full screen" }).evaluate(el => document.activeElement === el), true, "focus returns to full-screen button");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await blocks.nth(0).getByRole("button", { name: "Full screen" }).click();
  const interactiveDialog = page.getByRole("dialog", { name: "Code preview" });
  await interactiveDialog.getByRole("button", { name: "Enable interactive preview" }).click();
  await interactiveDialog.getByText("The download contains the original static preview; interactive changes and scripts are not included.").waitFor();
  const [interactiveDownload] = await Promise.all([page.waitForEvent("download"), interactiveDialog.getByRole("button", { name: "Download static preview" }).click()]);
  const interactiveExport = await readFile(await interactiveDownload.path(), "utf8");
  assert.match(interactiveExport, /<h1 id="title">Hello<\/h1>/);
  assert.doesNotMatch(interactiveExport, /<script/i);
  await interactiveDialog.locator(".rich-preview-console").getByText("HTML error", { exact: true }).waitFor();
  await interactiveDialog.frameLocator("iframe").locator("body").evaluate(el => { el.dataset.layoutMarker = "interactive"; });
  await interactiveDialog.getByRole("button", { name: "Hide code" }).click();
  await interactiveDialog.getByRole("button", { name: "Show code" }).click();
  assert.equal(await interactiveDialog.frameLocator("iframe").locator("body").getAttribute("data-layout-marker"), "interactive");
  await interactiveDialog.locator(".rich-preview-console").getByText("HTML error", { exact: true }).waitFor();
  await interactiveDialog.getByRole("button", { name: "Exit full screen" }).click();
  await blocks.nth(0).getByRole("button", { name: "Stop interactive preview" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await blocks.nth(4).getByRole("button", { name: "Run offline" }).click();
  await blocks.nth(4).locator(".rich-preview-result").getByText("Preview failure", { exact: false }).waitFor({ timeout: 15000 });
  await blocks.nth(4).getByText("JS works 42 undefined undefined", { exact: false }).waitFor();
  const [resultDownload] = await Promise.all([page.waitForEvent("download"), blocks.nth(4).getByRole("button", { name: "Download result" }).click()]);
  const resultExport = await readFile(await resultDownload.path(), "utf8");
  assert.equal(resultDownload.suggestedFilename(), "javascript-result.txt");
  assert.match(resultExport, /Status: error/);
  assert.match(resultExport, /Preview failure/);
  assert.match(resultExport, /JS works 42 undefined undefined/);
  await blocks.nth(4).getByText("Check the JavaScript code and try again.").waitFor();
  await blocks.nth(4).getByRole("button", { name: "Full screen" }).click();
  await page.getByRole("dialog", { name: "Code preview" }).locator(".rich-preview-result").getByText("Preview failure", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Exit full screen" }).click();
  await blocks.nth(4).locator(".rich-preview-result").getByText("Preview failure", { exact: false }).waitFor();
  await blocks.nth(4).getByRole("button", { name: "Clear console" }).click();
  await blocks.nth(4).getByText("No console output yet.").waitFor();
  await blocks.nth(5).getByRole("button", { name: "Run offline" }).click();
  await blocks.nth(5).getByRole("button", { name: "Stop execution" }).click();
  await blocks.nth(5).getByText("Execution cancelled", { exact: false }).waitFor();
  await blocks.nth(6).getByRole("button", { name: "Run offline" }).click();
  await blocks.nth(6).getByText("Execution status: Execution timed out", { exact: true }).waitFor({ timeout: 15000 });
  await blocks.nth(5).getByRole("button", { name: "Run offline" }).click();
  await blocks.nth(5).getByRole("button", { name: "Close preview" }).click();
  await page.waitForFunction(() => window.previewWorkers.terminated === 4);
  assert.equal(await page.evaluate(() => window.previewWorkers.started), 4);
  assert.equal(await page.evaluate(() => window.previewWorkers.terminated), 4);
  assert.equal(externalRequests, 0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => { window.holdPreviewEvents = true; });
  await blocks.nth(5).getByRole("button", { name: "Preview", exact: true }).click();
  await blocks.nth(5).getByRole("button", { name: "Run offline" }).click();
  await page.waitForFunction(() => window.previewWorkers.started === 5);
  await blocks.nth(0).getByRole("button", { name: "Enable interactive preview" }).click();
  await html.locator("#title").getByText("Rendered HTML").waitFor();
  await blocks.nth(3).getByRole("button", { name: "Enable interactive preview" }).click();
  await blocks.nth(3).locator(".rich-preview-console summary").click();
  await blocks.nth(3).frameLocator("iframe").locator("body").evaluate(() => console.log("second preview only"));
  await blocks.nth(3).locator(".rich-preview-console").getByText("second preview only", { exact: true }).waitFor();
  assert.equal(await blocks.nth(0).locator(".rich-preview-console").getByText("second preview only", { exact: true }).count(), 0, "interactive logs must stay isolated by iframe");
  await page.evaluate(() => { window.liveFirst = document.querySelectorAll('.message.assistant .rich-code')[0].querySelector('iframe'); window.visibleStatic = document.querySelectorAll('.message.assistant .rich-code')[2].querySelector('iframe'); window.liveSecond = document.querySelectorAll('.message.assistant .rich-code')[3].querySelector('iframe'); });
  await blocks.nth(2).locator(".rich-code-preview").evaluate((panel) => panel.scrollIntoView({ block: "center" }));
  await page.waitForFunction(() => {
    const pane = document.querySelector(".conversation").getBoundingClientRect();
    const panels = document.querySelectorAll(".message.assistant .rich-code");
    const first = panels[1].querySelector(".rich-code-preview").getBoundingClientRect();
    const visible = panels[2].querySelector(".rich-code-preview").getBoundingClientRect();
    return first.bottom <= pane.top && visible.bottom > pane.top && visible.top < pane.bottom;
  });
  const more = page.locator(".topbar-more summary");
  const pauseAll = page.getByRole("button", { name: "Pause offscreen static previews", exact: true });
  await more.click();
  page.once("dialog", async (dialog) => { assert.match(dialog.message(), /inputs and scroll positions? will reset/i); await dialog.dismiss(); });
  await pauseAll.click();
  assert.equal(await page.locator('.rich-code-preview[data-paused="true"]').count(), 0, "cancelling must leave all previews running");
  await more.click();
  page.once("dialog", async (dialog) => { assert.match(dialog.message(), /interactive previews and JavaScript runs are not affected/i); await dialog.accept(); });
  await pauseAll.click();
  await page.waitForFunction(() => document.querySelectorAll('.rich-code-preview[data-paused="true"]').length === 1);
  assert.equal(await blocks.nth(1).locator("iframe").count(), 0);
  assert.equal(await page.evaluate(() => window.visibleStatic === document.querySelectorAll('.message.assistant .rich-code')[2].querySelector('iframe')), true, "visible static previews must not be paused");
  assert.equal(await page.evaluate(() => window.liveFirst === document.querySelectorAll('.message.assistant .rich-code')[0].querySelector('iframe') && window.liveSecond === document.querySelectorAll('.message.assistant .rich-code')[3].querySelector('iframe')), true, "interactive frames must remain the same instances");
  await blocks.nth(3).frameLocator("iframe").locator("body").evaluate(() => console.log("after batch"));
  await blocks.nth(3).locator(".rich-preview-console").getByText("after batch", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".conversation").evaluate((pane) => { pane.dispatchEvent(new WheelEvent("wheel", { deltaY: 1, bubbles: true })); pane.scrollTop = pane.scrollHeight; });
  await more.click();
  page.once("dialog", async (dialog) => { await dialog.accept(); });
  await pauseAll.click();
  await page.waitForFunction(() => document.querySelectorAll('.rich-code-preview[data-paused="true"]').length === 2);
  assert.equal(await blocks.nth(2).locator("iframe").count(), 0, "mobile action pauses the remaining offscreen static preview");
  assert.equal(await page.evaluate(() => window.previewWorkers.terminated), 4, "batch pause must not terminate an active JavaScript worker");
  await blocks.nth(5).getByRole("button", { name: "Stop execution" }).click();
  await page.waitForFunction(() => window.previewWorkers.terminated === 5);
  await blocks.nth(1).getByRole("button", { name: "Resume static preview" }).click();
  await blocks.nth(1).frameLocator("iframe").getByText("External").waitFor();
  await more.click();
  await pauseAll.click();
  await page.getByText("No offscreen static previews to pause.").first().waitFor();
  await blocks.nth(0).getByRole("button", { name: "Stop interactive preview" }).click();
  await blocks.nth(3).frameLocator("iframe").locator("body").evaluate(() => console.log("after first stopped"));
  await blocks.nth(3).locator(".rich-preview-console").getByText("after first stopped", { exact: true }).waitFor();
  await blocks.nth(3).getByRole("button", { name: "Stop interactive preview" }).click();
  assert.equal(externalRequests, 0, "pausing and resuming static previews must not issue external requests");
  const navigation = page.waitForRequest(request => request.url().startsWith("https://preview-network.invalid/"));
  await blocks.nth(1).getByRole("button", { name: "Enable interactive preview" }).click();
  await navigation;
  await blocks.nth(0).getByRole("button", { name: "Close preview" }).click();
  assert.equal(await blocks.nth(0).locator("iframe").count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  console.log("PASS: static preview blocks scripts and external resources, interactive opt-in, offline JavaScript cancellation and timeout");
} finally { await browser.close(); }
