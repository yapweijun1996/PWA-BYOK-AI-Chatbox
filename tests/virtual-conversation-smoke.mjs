import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ["--no-sandbox"],
});
const replyGate = Promise.withResolvers();
try {
  const context = await browser.newContext({
    locale: "en-US",
    viewport: { width: 1100, height: 800 },
  });
  const page = await context.newPage();
  if (process.env.VIRTUAL_CPU_RATE) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.VIRTUAL_CPU_RATE) });
  }
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.locator('html[data-startup="ready"]').waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("luma-chat");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result,
            tx = db.transaction(["conversations", "settings"], "readwrite");
          const messages = Array.from({ length: 400 }, (_, i) => ({
            id: `virtual-${i}`,
            role: i % 2 ? "assistant" : "user",
            content:
              `Virtual message ${i}. ` + (i === 0 ? "Search target unique. " : i === 200 ? "Search middle unique. " : "") + "Plain text ".repeat(1 + (i % 20)),
            createdAt: 1700000000000 + i,
            status: "complete",
          }));
          tx.objectStore("conversations").put({
            id: "virtual-chat",
            title: "Virtual test",
            updatedAt: Date.now(),
            draft: "",
            messages,
          });
          tx.objectStore("conversations").put({
            id: "rich-chat",
            title: "Rich test",
            updatedAt: 1,
            draft: "",
            messages: messages.map((message, i) => ({
              ...message,
              id: `rich-${i}`,
              content:
                i === 397
                  ? "```html\n<h1>Interactive</h1>\n```"
                  : i === 398
                  ? `${message.content}\n\n\`\`\`javascript\nconst retained = true;\n\`\`\``
                  : message.content,
              attachments: i === 398 ? [{ id: "file", name: "notes.txt", mime: "text/plain", size: 4, data: "test" }] : undefined,
              reasoning: i === 397 ? "Reasoning example.\n\n```html\n<div>Reasoning preview</div>\n```" : undefined,
              toolExecutions: i === 399 ? [{ id: "tool", name: "text_tool", code: "input", startedAt: 1700000000000, result: { status: "success", durationMs: 1, console: [], value: { text: "done" } } }] : undefined,
            })),
          });
          const branchMessages = Array.from({ length: 300 }, (_, i) => ({
            id: `branch-${i}`,
            parentId: i ? `branch-${i - 1}` : null,
            role: "user",
            content: `Branch message ${i}`,
            createdAt: 1700000000000 + i,
            status: "complete",
          }));
          branchMessages.push({ id: "branch-hidden", parentId: "branch-248", role: "user", content: "Hidden branch unique", createdAt: 1700000000500, status: "complete" });
          tx.objectStore("conversations").put({ id: "branch-chat", title: "Branch test", updatedAt: 2, draft: "", branchVersion: 1, activeMessageId: "branch-299", preferredBranches: {}, messages: branchMessages });
          tx.objectStore("settings").put("virtual-chat", "activeConversation");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
  );
  await page.reload();
  await page.locator('html[data-startup="ready"]').waitFor();
  const pane = page.locator(".conversation"),
    list = page.locator(".messages"),
    rows = list.locator(".message");
  assert.equal(await rows.count(), 400);
  assert.equal(await list.locator(".response-inspector-content").count(), await list.locator(".response-inspector").count(), "full mode retains collapsed inspector content for browser Find");
  const enable = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    await page
      .getByRole("checkbox", { name: "Experimental long conversation mode" })
      .check();
    await page.getByRole("button", { name: "Back to chat" }).click();
    await page.waitForFunction(
      () => document.querySelector(".messages")?.dataset.virtualized === "true",
    );
  };
  await enable();
  assert.ok(
    (await rows.count()) < 100,
    "only a window of rows should be mounted",
  );
  await page.getByText("Virtual message 399.", { exact: false }).waitFor();
  await page.reload();
  await page.locator('html[data-startup="ready"]').waitFor();
  await page.waitForFunction(
    () => document.querySelector(".messages")?.dataset.virtualized === "true",
  );
  assert.ok(
    (await rows.count()) < 100,
    "reload should mount only the virtual window",
  );
  await page.getByText("Virtual message 399.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Show full conversation" }).click();
  await page.waitForFunction(() => {
    const pane = document.querySelector(".conversation");
    return pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 2;
  });
  assert.equal(
    await rows.count(),
    400,
    "full mode should restore all rows at the bottom",
  );
  await enable();
  const other = await page.context().newPage();
  await other.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await other.locator('html[data-startup="ready"]').waitFor();
  assert.equal(
    await other.locator(".messages").getAttribute("data-virtualized"),
    "false",
    "another tab must default to full mode",
  );
  assert.equal(await other.locator(".message").count(), 400);
  await other.close();
  await pane.evaluate((el) => {
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
    el.scrollTop = 0;
  });
  await page.getByText("Virtual message 0.", { exact: false }).waitFor();
  assert.ok((await rows.count()) < 100);
  await page.getByRole("button", { name: "Jump to latest" }).click();
  await page.getByText("Virtual message 399.", { exact: false }).waitFor();
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  await pane.evaluate((el) => {
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
    el.scrollTop = el.scrollHeight / 2;
  });
  await page.waitForFunction(() => {
    const el = document.querySelector(".conversation");
    const rows = document.querySelectorAll(".messages > [data-message-id]");
    return (
      rows.length &&
      [...rows].some(
        (row) =>
          row.getBoundingClientRect().top >= el.getBoundingClientRect().top &&
          row.getBoundingClientRect().bottom <=
            el.getBoundingClientRect().bottom,
      )
    );
  });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const previousScroll = await pane.evaluate((el) => el.scrollTop);
  await pane.evaluate((el) => {
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
    el.scrollTop -= 60;
  });
  await page.waitForFunction(
    (previous) =>
      document.querySelector(".conversation").scrollTop <= previous - 50,
    previousScroll,
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.ok(
    await pane.evaluate(
      (el, previous) => el.scrollTop <= previous - 50,
      previousScroll,
    ),
    "window updates must not undo user scrolling",
  );
  const before = await pane.evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    const rows = [...el.querySelectorAll(".messages > [data-message-id]")];
    const first = rows.find((row) => row.getBoundingClientRect().bottom > top);
    const above = rows.find(
      (row) => row.getBoundingClientRect().bottom < top - 5,
    );
    if (!first || !above)
      throw new Error("expected an overscanned row above viewport");
    const result = {
      id: first.dataset.messageId,
      offset: first.getBoundingClientRect().top - top,
    };
    above.style.minHeight = `${above.getBoundingClientRect().height + 120}px`;
    return result;
  });
  await page.waitForFunction(
    ({ id, offset }) => {
      const pane = document.querySelector(".conversation");
      const row = [...pane.querySelectorAll("[data-message-id]")].find(
        (item) => item.dataset.messageId === id,
      );
      return (
        row &&
        Math.abs(
          row.getBoundingClientRect().top -
            pane.getBoundingClientRect().top -
            offset,
        ) < 4
      );
    },
    before,
    { timeout: 3000 },
  );
  const after = await pane.evaluate((el, id) => {
    const row = [...el.querySelectorAll("[data-message-id]")].find(
      (item) => item.dataset.messageId === id,
    );
    return (
      row && row.getBoundingClientRect().top - el.getBoundingClientRect().top
    );
  }, before.id);
  assert.ok(
    after !== null && Math.abs(after - before.offset) < 4,
    `reading anchor moved: ${before.offset} to ${after}`,
  );
  await page.setViewportSize({ width: 900, height: 800 });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForFunction(
    ({ id, offset }) => {
      const pane = document.querySelector(".conversation");
      const row = [...pane.querySelectorAll("[data-message-id]")].find(
        (item) => item.dataset.messageId === id,
      );
      return (
        row &&
        Math.abs(
          row.getBoundingClientRect().top -
            pane.getBoundingClientRect().top -
            offset,
        ) < 8
      );
    },
    before,
    { timeout: 6000 },
  );
  await page.evaluate(() =>
    document.fonts.dispatchEvent(new Event("loadingdone")),
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForFunction(
    ({ id, offset }) => {
      const pane = document.querySelector(".conversation");
      const row = [...pane.querySelectorAll("[data-message-id]")].find(
        (item) => item.dataset.messageId === id,
      );
      return (
        row &&
        Math.abs(
          row.getBoundingClientRect().top -
            pane.getBoundingClientRect().top -
            offset,
        ) < 8
      );
    },
    before,
    { timeout: 6000 },
  );
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".sidebar")).visibility ===
      "hidden",
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForFunction(
    ({ id, offset }) => {
      const pane = document.querySelector(".conversation");
      const row = [...pane.querySelectorAll("[data-message-id]")].find(
        (item) => item.dataset.messageId === id,
      );
      return (
        row &&
        Math.abs(
          row.getBoundingClientRect().top -
            pane.getBoundingClientRect().top -
            offset,
        ) < 8
      );
    },
    before,
    { timeout: 6000 },
  );
  await page.setViewportSize({ width: 900, height: 800 });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForFunction(
    ({ id, offset }) => {
      const pane = document.querySelector(".conversation");
      const row = [...pane.querySelectorAll("[data-message-id]")].find(
        (item) => item.dataset.messageId === id,
      );
      return (
        row &&
        Math.abs(
          row.getBoundingClientRect().top -
            pane.getBoundingClientRect().top -
            offset,
        ) < 8
      );
    },
    before,
    { timeout: 6000 },
  );
  await page.getByRole("button", { name: "Show full conversation" }).click();
  assert.equal(await rows.count(), 400);
  const restored = await pane.evaluate((el, id) => {
    const row = [...el.querySelectorAll("[data-message-id]")].find(
      (item) => item.dataset.messageId === id,
    );
    return row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, before.id);
  assert.ok(
    Math.abs(restored - before.offset) < 4,
    `full mode moved the reading anchor: ${before.offset} to ${restored}`,
  );
  await enable();
  await page.getByRole("button", { name: "Rich test", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector(".messages")?.dataset.virtualized === "true",
  );
  assert.ok((await rows.count()) < 100, "rich content should remain virtualized");
  await page.getByText("notes.txt", { exact: false }).waitFor();
  assert.equal(await list.locator('[data-message-id="rich-397"] .reasoning .rich-message').count(), 0);
  assert.equal(await list.locator('[data-message-id="rich-397"] .response-inspector-content').count(), 0);
  assert.equal(await list.locator('[data-message-id="rich-399"] .tool-execution-body').count(), 0);
  await list.locator('[data-message-id="rich-396"]').getByRole("button", { name: "Copy", exact: true }).focus();
  await pane.evaluate((el) => { el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true })); el.scrollTop = 0; });
  await page.getByText("Virtual message 0.", { exact: false }).waitFor();
  await page.waitForTimeout(2000);
  assert.equal(await page.evaluate(() => document.activeElement?.closest("[data-message-id]")?.dataset.messageId), "rich-396", "focused messages must not be automatically released");
  assert.equal(await list.locator('[data-message-id="rich-396"]').count(), 1);
  await page.getByRole("button", { name: "Jump to latest" }).click();
  await list.locator('[data-message-id="rich-398"]').getByRole("button", { name: "Wrap", exact: true }).click();
  const previewButton = list.locator('[data-message-id="rich-397"]').getByRole("button", { name: "Preview", exact: true });
  await previewButton.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const beforePress = await previewButton.boundingBox();
  await page.mouse.move(beforePress.x + beforePress.width / 2, beforePress.y + beforePress.height / 2);
  await page.mouse.down();
  await page.getByRole("button", { name: "Release all retained views" }).waitFor({ state: "visible" });
  await page.waitForFunction(() => ![...document.querySelectorAll(".virtual-notice button")].find((button) => button.textContent.includes("Release all retained views"))?.disabled);
  const afterPress = await previewButton.boundingBox();
  assert.ok(Math.abs(beforePress.x - afterPress.x) < 2 && Math.abs(beforePress.y - afterPress.y) < 2, "retaining a message must not move the pressed control");
  await page.mouse.up();
  await list.locator('[data-message-id="rich-397"]').getByRole("button", { name: "Close preview", exact: true }).waitFor({ state: "attached" });
  await list.locator('[data-message-id="rich-397"] .message-answer iframe').waitFor({ state: "attached" });
  const reasoning = list.locator('[data-message-id="rich-397"] .reasoning');
  await reasoning.locator("summary").click();
  await reasoning.getByRole("button", { name: "Preview", exact: true }).click();
  await reasoning.locator("iframe").waitFor({ state: "attached" });
  await page.evaluate(() => { window.testPreviewFrame = document.querySelector('[data-message-id="rich-397"] .message-answer iframe'); window.testReasoningFrame = document.querySelector('[data-message-id="rich-397"] .reasoning iframe'); });
  await reasoning.locator("summary").click();
  await page.waitForFunction(() => !document.querySelector('[data-message-id="rich-397"] .reasoning').open);
  assert.equal(await reasoning.locator("iframe").count(), 1, "closing reasoning must not destroy its active preview");
  const inspector = list.locator('[data-message-id="rich-397"] .response-inspector');
  await inspector.locator("summary").click();
  await inspector.locator(".response-inspector-content").waitFor();
  await inspector.getByRole("button", { name: "Explain metric sources" }).click();
  await inspector.locator(".response-inspector-content").evaluate((element) => { element.dataset.testPreserved = "yes"; });
  await inspector.locator("summary").click();
  await page.waitForFunction(() => !document.querySelector('[data-message-id="rich-397"] .response-inspector').open);
  assert.equal(await inspector.locator(".response-inspector-content").getAttribute("data-test-preserved"), "yes", "closing an opened inspector must preserve its DOM");
  assert.equal(await inspector.locator(".response-explain-button").getAttribute("aria-expanded"), "true");
  await pane.evaluate((el) => { el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true })); el.scrollTop = 0; });
  await page.getByText("Virtual message 0.", { exact: false }).waitFor();
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  assert.ok((await rows.count()) < 100, "preview should pin only its message");
  assert.equal(await page.evaluate(() => document.querySelector('[data-message-id="rich-397"] .message-answer iframe') === window.testPreviewFrame && document.querySelector('[data-message-id="rich-397"] .reasoning iframe') === window.testReasoningFrame), true, "answer and collapsed reasoning previews must stay mounted while reading elsewhere");
  await page.getByRole("button", { name: "Jump to latest" }).click();
  await list.locator(".tool-execution > summary").click();
  assert.equal(await list.locator(".tool-execution").getAttribute("open"), "");
  await list.locator(".tool-execution-body").waitFor();
  await list.locator(".tool-execution-body").evaluate((element) => { element.dataset.testPreserved = "yes"; });
  await list.locator(".tool-execution > summary").click();
  await page.waitForFunction(() => !document.querySelector(".tool-execution").open);
  assert.equal(await list.locator(".tool-execution-body").getAttribute("data-test-preserved"), "yes");
  await list.locator(".tool-execution > summary").click();
  await list.locator(".tool-execution-body").waitFor();
  await pane.evaluate((el) => { el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true })); el.scrollTop = 0; });
  await page.getByText("Virtual message 0.", { exact: false }).waitFor();
  assert.equal(await list.locator(".tool-execution").getAttribute("open"), "", "expanded tool remains mounted");
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  assert.ok((await rows.count()) < 100);
  await list.locator('[data-message-id="rich-396"]').waitFor({ state: "detached", timeout: 10000 });
  assert.equal(await list.locator('[data-message-id="rich-398"] pre').getAttribute("data-wrap"), "true", "automatic cleanup must preserve code wrap state");
  assert.equal(await page.evaluate(() => document.querySelector('[data-message-id="rich-397"] .message-answer iframe') === window.testPreviewFrame && document.querySelector('[data-message-id="rich-397"] .reasoning iframe') === window.testReasoningFrame), true, "automatic cleanup must keep both previews");
  const anchorBeforeRelease = await pane.evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    const row = [...el.querySelectorAll(".messages > [data-message-id]")].find((item) => item.getBoundingClientRect().bottom > top);
    return { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - top };
  });
  await page.getByRole("button", { name: "Release inactive views" }).click();
  await page.getByText(/Released \d+ inactive views; \d+ remain protected\./).first().waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('[data-message-id="rich-397"] .message-answer iframe') === window.testPreviewFrame), true);
  assert.equal(await list.locator(".tool-execution").getAttribute("open"), "");
  page.once("dialog", async (dialog) => { assert.match(dialog.message(), /open previews/i); await dialog.dismiss(); });
  await page.getByRole("button", { name: "Release all retained views" }).click();
  assert.equal(await list.locator('[data-message-id="rich-397"] iframe').count(), 2, "cancelling release preserves both previews");
  await page.locator(".topbar-more summary").click();
  page.once("dialog", async (dialog) => { assert.match(dialog.message(), /inputs and scroll positions will reset/i); await dialog.accept(); });
  await page.getByRole("button", { name: "Pause offscreen static previews", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-message-id="rich-397"] .rich-code-preview[data-paused="true"]').length === 2);
  assert.equal(await list.locator('[data-message-id="rich-397"] iframe').count(), 0, "offscreen retained previews should release their frames");
  assert.equal(await list.locator('[data-message-id="rich-397"]').count(), 1, "pausing must keep the retained message and its controls");
  assert.equal(await reasoning.evaluate((element) => element.open), false, "batch pause must not expand collapsed reasoning");
  await list.locator('[data-message-id="rich-397"] .message-answer').getByRole("button", { name: "Resume static preview" }).click();
  await list.locator('[data-message-id="rich-397"] .message-answer iframe').waitFor({ state: "attached" });
  await pane.evaluate((el) => { el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true })); el.scrollTop = 0; });
  await page.getByText("Virtual message 0.", { exact: false }).waitFor();
  page.once("dialog", async (dialog) => { assert.match(dialog.message(), /Running preview code may stop/); await dialog.accept(); });
  await page.getByRole("button", { name: "Release all retained views" }).click();
  await page.waitForFunction(() => !document.querySelector('[data-message-id="rich-397"]'));
  const anchorAfterRelease = await pane.evaluate((el, id) => {
    const row = [...el.querySelectorAll(".messages > [data-message-id]")].find((item) => item.dataset.messageId === id);
    return row && row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, anchorBeforeRelease.id);
  assert.ok(anchorAfterRelease !== null && Math.abs(anchorAfterRelease - anchorBeforeRelease.offset) < 4, "releasing retained messages must preserve the reading anchor");
  const storedRich = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("luma-chat");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction("conversations").objectStore("conversations").get("rich-chat");
      get.onsuccess = () => { db.close(); resolve(get.result); };
      get.onerror = () => { db.close(); reject(get.error); };
    };
  }));
  assert.equal(storedRich.messages.length, 400, "releasing views must not delete saved messages");
  assert.ok(storedRich.messages.some((message) => message.id === "rich-397" && message.content.includes("Interactive")));
  await page.getByRole("button", { name: "Virtual test", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector(".messages")?.dataset.virtualized === "true" && document.querySelector('[data-message-id="virtual-399"]'),
  );
  await rows.last().getByRole("button", { name: "Copy", exact: true }).focus();
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  assert.ok((await rows.count()) < 100, "focusing a message must retain only that row");
  assert.equal(
    await page.evaluate(
      () => document.activeElement?.closest("[data-message-id]")?.dataset.messageId,
    ),
    "virtual-399",
  );
  const selectionBox = await page.locator('[data-message-id="virtual-399"] .message-answer p').boundingBox();
  await page.mouse.move(selectionBox.x + 3, selectionBox.y + selectionBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(selectionBox.x + 90, selectionBox.y + selectionBox.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector(".messages")?.dataset.virtualized === "false");
  assert.ok((await page.evaluate(() => getSelection().toString())).length > 0, "mouse drag selection survives the transition");
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.getByRole("button", { name: "Resume virtual mode" }).click();
  await page.waitForFunction(() => document.querySelector(".messages")?.dataset.virtualized === "true");
  await page.evaluate(() => {
    const text = document.querySelector(
      ".messages .message-answer p",
    ).firstChild;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, Math.min(7, text.length));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.waitForFunction(
    () => document.querySelector(".messages")?.dataset.virtualized === "false",
  );
  assert.equal(
    await rows.count(),
    400,
    "text selection must restore full mode",
  );
  assert.ok(
    (await page.evaluate(() => getSelection().toString())).length > 0,
    "selection should remain available after restoring full mode",
  );
  const copied = await page.evaluate(() => {
    const rows = document.querySelectorAll(".messages > [data-message-id]");
    const range = document.createRange();
    range.setStartBefore(rows[0]);
    range.setEndAfter(rows[rows.length - 1]);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const clipboard = new DataTransfer();
    document.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData: clipboard,
      }),
    );
    selection.removeAllRanges();
    return clipboard.getData("text/plain");
  });
  assert.match(copied, /Virtual message 0\./);
  assert.match(copied, /Virtual message 399\./);
  await page.getByRole("button", { name: "Resume virtual mode" }).click();
  await page.waitForFunction(() => document.querySelector(".messages")?.dataset.virtualized === "true");
  await page.route("http://localhost:1234/v1/**", async (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    await replyGate.promise;
    return route.fulfill({
      status: 200,
      headers: { ...headers, "Content-Type": "text/event-stream" },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Virtual reply" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "LM Studio", exact: true }).click();
  await page.getByLabel("Model ID").fill("virtual-test");
  await page.getByRole("button", { name: "Set as default provider" }).click();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.waitForFunction(
    () => document.querySelector(".messages")?.dataset.virtualized === "true",
  );
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Continue");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForFunction(
    () =>
      document.querySelector(".messages")?.dataset.virtualized === "false" &&
      !sessionStorage.getItem("luma:virtual-experiment"),
  );
  assert.ok(
    (await rows.count()) >= 400,
    "starting a reply must restore full mode",
  );
  replyGate.resolve();
  await page.getByText("Virtual reply", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Send message" }).waitFor();
  await enable();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.virtualCopied = text; } } }));
  await page.getByRole("button", { name: "Copy conversation", exact: true }).click();
  const copiedConversation = await page.evaluate(() => window.virtualCopied);
  assert.match(copiedConversation, /Virtual message 0\./);
  assert.match(copiedConversation, /Virtual message 399\./);
  assert.match(copiedConversation, /Virtual reply/);
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  await page.evaluate(() => { window.maxVirtualRows = document.querySelectorAll(".messages > [data-message-id]").length; window.virtualObserver = new MutationObserver(() => { window.maxVirtualRows = Math.max(window.maxVirtualRows, document.querySelectorAll(".messages > [data-message-id]").length); }); window.virtualObserver.observe(document.querySelector(".conversation"), { childList: true, subtree: true }); });
  await page.getByRole("button", { name: "Search conversations" }).click();
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  const search = page.getByRole("dialog", { name: "Search conversations" });
  await search.getByRole("searchbox", { name: "Search conversations" }).fill("Search target unique");
  await search.getByRole("button", { name: /Message match.*Search target unique/ }).first().click();
  await page.waitForFunction(() => document.activeElement?.dataset.messageId === "virtual-0");
  assert.equal(await page.evaluate(() => sessionStorage.getItem("luma:virtual-experiment")), "1");
  await page.waitForFunction(() => document.querySelector(".messages")?.dataset.virtualized === "true", null, { timeout: 12000 });
  assert.ok(await page.locator('[data-message-id="virtual-0"]').isVisible());
  await page.getByRole("button", { name: "Search conversations" }).click();
  await search.getByRole("searchbox", { name: "Search conversations" }).fill("Search middle unique");
  await search.getByRole("button", { name: /Virtual test.*Message match.*Search middle unique/ }).first().click();
  await page.waitForFunction(() => document.activeElement?.dataset.messageId === "virtual-200");
  assert.ok(await page.locator('[data-message-id="virtual-200"]').isVisible());
  await page.getByRole("button", { name: "Search conversations" }).click();
  await search.getByRole("searchbox", { name: "Search conversations" }).fill("Search middle unique");
  await search.getByRole("button", { name: /Rich test.*Message match.*Search middle unique/ }).first().click();
  await page.waitForFunction(() => document.activeElement?.dataset.messageId === "rich-200");
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  await page.getByRole("button", { name: "Search conversations" }).click();
  await search.getByRole("searchbox", { name: "Search conversations" }).fill("Hidden branch unique");
  await search.getByRole("button", { name: /Branch test.*Message match.*Hidden branch unique/ }).first().click();
  await page.waitForFunction(() => document.activeElement?.dataset.messageId === "branch-hidden");
  assert.equal(await list.getAttribute("data-virtualized"), "true");
  assert.ok(await page.locator('[data-message-id="branch-hidden"]').isVisible());
  await page.waitForFunction(() => {
    const pane = document.querySelector(".conversation").getBoundingClientRect();
    const row = document.querySelector('[data-message-id="branch-hidden"]').getBoundingClientRect();
    return row.top < pane.bottom && row.bottom > pane.top;
  });
  assert.ok(await page.evaluate(() => { window.virtualObserver.disconnect(); return window.maxVirtualRows < 100; }), "search must never mount the full conversation");
  await page.reload();
  await page.locator('html[data-startup="ready"]').waitFor();
  await page.waitForFunction(() => document.querySelector(".messages")?.dataset.virtualized === "true");
  console.log(
    "PASS: opt-in virtual window, measured heights, anchor restoration, windowed search, retained interactions and full-mode default",
  );
} finally {
  replyGate.resolve();
  await browser.close();
}
