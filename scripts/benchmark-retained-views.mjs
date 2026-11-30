import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { chromium } from "playwright-core";
import { chromePath } from "../tests/browser-launch.mjs";

// Isolated synthetic fixture. No user data, services or credentials are read.
const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:55167/";
const messageCount = Number(process.env.MESSAGE_COUNT || 1000);
const repetitions = Number(process.env.REPETITIONS || 3);
const previewReleaseDelayMs = Number(process.env.PREVIEW_RELEASE_DELAY_MS || 0);
const pauseOffscreen = process.env.PREVIEW_PAUSE_OFFSCREEN === "1";
const pauseSettleMs = Number(process.env.PREVIEW_PAUSE_SETTLE_MS || 0);
const scenarios = (process.env.SCENARIOS || "inactive,tool,preview").split(",");
const checkpoints = {
  inactive: [0, 50, 150, 300],
  tool: [0, 50, 150, 300],
  preview: [0, 10, 25, 50],
};
if (!Number.isInteger(messageCount) || messageCount < 400 || !Number.isInteger(repetitions) || repetitions < 1 || !Number.isFinite(previewReleaseDelayMs) || previewReleaseDelayMs < 0 || !Number.isFinite(pauseSettleMs) || pauseSettleMs < 0 || scenarios.some((s) => !checkpoints[s])) throw new Error("Invalid benchmark settings");
const round = (n) => Math.round(n * 10) / 10;
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

async function pss(browserSession) {
  const { processInfo } = await browserSession.send("SystemInfo.getProcessInfo");
  const samples = await Promise.all(processInfo.map(async ({ id, type }) => {
    try {
      const text = await readFile(`/proc/${id}/smaps_rollup`, "utf8");
      const match = /^Pss:\s+(\d+)\s+kB$/m.exec(text);
      return match ? { type, kb: Number(match[1]) } : null;
    } catch { return null; }
  }));
  const read = samples.filter(Boolean);
  return { pssMiB: read.length ? round(read.reduce((total, item) => total + item.kb, 0) / 1024) : null, processCount: read.length, reportedProcesses: processInfo.length };
}

async function inputLatency(page) {
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  const durations = [];
  for (let i = 0; i < 25; i++) {
    const start = performance.now();
    await box.fill(i % 2 ? "benchmark" : "benchmarks");
    await page.evaluate(frames);
    durations.push(performance.now() - start);
  }
  await box.fill("");
  return { inputP50Ms: round(percentile(durations, 0.5)), inputP95Ms: round(percentile(durations, 0.95)) };
}

async function snapshot(page, client, browserSession, seen, label) {
  // Report post-GC heap to reduce noise. This is not a peak-memory measurement.
  await client.send("HeapProfiler.collectGarbage");
  await page.evaluate(frames);
  const [metrics, counters, processMemory] = await Promise.all([
    client.send("Performance.getMetrics"),
    client.send("Memory.getDOMCounters"),
    pss(browserSession),
  ]);
  const latency = await inputLatency(page);
  const map = Object.fromEntries(metrics.metrics.map(({ name, value }) => [name, value]));
  const dom = await page.evaluate((retainedIds) => {
    const root = document.querySelector(".messages");
    const ids = new Set([...root.querySelectorAll(":scope > [data-message-id]")].map((row) => row.dataset.messageId));
    return {
      virtualized: root.dataset.virtualized === "true",
      mountedMessages: ids.size,
      retainedStillMounted: retainedIds.filter((id) => ids.has(id)).length,
      messageDescendants: root.querySelectorAll("*").length,
      openDetails: root.querySelectorAll(".tool-execution[open]").length,
      previewFrames: root.querySelectorAll(".rich-code-preview iframe").length,
      pausedPreviews: root.querySelectorAll('.rich-code-preview[data-paused="true"]').length,
    };
  }, [...seen]);
  return { label, retainedRequested: seen.size, ...dom, jsHeapMiB: round(map.JSHeapUsedSize / 1048576), cdpNodes: counters.nodes, cdpDocuments: counters.documents, jsEventListeners: counters.jsEventListeners, ...processMemory, ...latency };
}

async function seed(page, count) {
  await page.evaluate((count) => new Promise((resolve, reject) => {
    const request = indexedDB.open("luma-chat");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(["conversations", "settings"], "readwrite");
      tx.objectStore("conversations").put({
        id: "retention-benchmark", title: "Synthetic retention benchmark", updatedAt: 1, draft: "", branchVersion: 1,
        activeMessageId: `bench-${count - 1}`, preferredBranches: {},
        messages: Array.from({ length: count }, (_, i) => ({
          id: `bench-${i}`, parentId: i ? `bench-${i - 1}` : null, role: "assistant", createdAt: 1700000000000 + i, status: "complete",
          content: `Synthetic response ${i}: **example** and $x^2$.\n\n\`\`\`html\n<div>Preview ${i}</div>\n\`\`\``,
          toolExecutions: [{ id: `tool-${i}`, name: "text_tool", code: `input ${i}`, startedAt: 1700000000000, result: { status: "success", durationMs: 1, console: [], value: { text: `result ${i}` } } }],
        })),
      });
      tx.objectStore("settings").put("retention-benchmark", "activeConversation");
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), count);
}

async function collect(page, scenario, target, seen) {
  let steps = 0;
  let stuck = 0;
  const started = performance.now();
  while (seen.size < target) {
    const result = await page.evaluate(({ scenario, seen, remaining }) => {
      const pane = document.querySelector(".conversation"), bounds = pane.getBoundingClientRect();
      const visited = new Set(seen);
      const rows = [...document.querySelectorAll(".messages > [data-message-id]")].filter((row) => {
        const r = row.getBoundingClientRect();
        return !visited.has(row.dataset.messageId) && r.bottom > bounds.top - 30 && r.top < bounds.bottom + 30;
      }).slice(0, Math.min(remaining, 12));
      for (const row of rows) {
        const control = scenario === "tool" ? row.querySelector(".tool-execution > summary") : scenario === "preview" ? [...row.querySelectorAll(".rich-code button")].find((button) => button.textContent.trim() === "Preview") : row.querySelector('.message-actions button[title="Copy"]');
        if (!control) throw new Error(`missing ${scenario} control for ${row.dataset.messageId}`);
        if (scenario === "inactive") control.focus({ preventScroll: true });
        else control.click();
      }
      return rows.map((row) => row.dataset.messageId);
    }, { scenario, seen: [...seen], remaining: target - seen.size });
    for (const id of result) seen.add(id);
    await page.evaluate(frames);
    if (seen.size >= target) break;
    const movement = await page.evaluate(() => {
      const pane = document.querySelector(".conversation");
      const before = pane.scrollTop;
      pane.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
      pane.scrollTop = Math.max(0, before - pane.clientHeight * 0.8);
      return { before, after: pane.scrollTop };
    });
    await page.evaluate(frames);
    stuck = movement.after >= movement.before - 1 ? stuck + 1 : 0;
    if (++steps > 2000 || stuck > 5) throw new Error(`${scenario}: reached ${seen.size}/${target} after ${steps} scrolls`);
  }
  return { interactionBatchMs: round(performance.now() - started), scrollSteps: steps };
}

console.log(JSON.stringify({ type: "method", messageCount, repetitions, scenarios, previewReleaseDelayMs, pauseOffscreen, pauseSettleMs, viewport: "1280x800", platform: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model, logicalCpus: cpus().length, hostMemoryMiB: round(totalmem() / 1048576), node: process.version, userData: "isolated seeded fixture", serviceWorkers: "blocked", gc: "main target before sample", pss: "sum of Linux PSS of processes reported by CDP SystemInfo; shared pages apportioned; not peak memory", latency: "25 Playwright fill operations through two animation frames; includes protocol and frame scheduling", inactivePressure: "synthetic pointer-down temporarily prevents cleanup, representing a prolonged interaction; pointer-up then allows cleanup" }));
for (const scenario of scenarios) {
  for (let run = 1; run <= repetitions; run++) {
    const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ["--no-sandbox"] });
    const browserSession = await browser.newBrowserCDPSession();
    try {
      console.log(JSON.stringify({ type: "run", scenario, run, browser: browser.version() }));
      const context = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
      const page = await context.newPage();
      await page.goto(baseUrl);
      await page.locator('html[data-startup="ready"]').waitFor();
      await seed(page, messageCount);
      await page.evaluate(() => sessionStorage.setItem("luma:virtual-experiment", "1"));
      await page.reload();
      await page.locator('html[data-startup="ready"]').waitFor({ timeout: 90000 });
      await page.waitForFunction(() => document.querySelector(".messages")?.dataset.virtualized === "true");
      await page.getByText(`Synthetic response ${messageCount - 1}:`, { exact: false }).waitFor();
      await page.evaluate(frames);
      const client = await context.newCDPSession(page);
      await client.send("Performance.enable");
      if (scenario === "inactive") await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })));
      const seen = new Set();
      for (const target of checkpoints[scenario]) {
        const work = target ? await collect(page, scenario, target, seen) : { interactionBatchMs: 0, scrollSteps: 0 };
        const result = await snapshot(page, client, browserSession, seen, `retained-${target}`);
        assert.equal(result.virtualized, true);
        assert.equal(result.retainedStillMounted, target, `${scenario} lost retained rows at ${target}`);
        if (scenario === "tool") assert.equal(result.openDetails, target);
        if (scenario === "preview") assert.equal(result.previewFrames, target);
        console.log(JSON.stringify({ type: "sample", scenario, run, ...work, ...result }));
      }
      if (scenario === "inactive") {
        const cleanupStarted = performance.now();
        await page.evaluate(() => {
          document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse" }));
          document.querySelector('.composer textarea')?.focus({ preventScroll: true });
        });
        await page.waitForFunction((ids) => {
          const mounted = new Set([...document.querySelectorAll(".messages > [data-message-id]")].map((row) => row.dataset.messageId));
          return ids.filter((id) => mounted.has(id)).length < ids.length / 2;
        }, [...seen], { timeout: 20000 });
        const cleanupMs = round(performance.now() - cleanupStarted);
        const cleaned = await snapshot(page, client, browserSession, seen, "after-idle-cleanup");
        assert.ok(cleaned.retainedStillMounted < seen.size / 2, "idle cleanup did not release most retained rows");
        console.log(JSON.stringify({ type: "sample", scenario, run, cleanupMs, ...cleaned }));
      } else {
        // Confirm the idle policy keeps genuinely open state before measuring
        // the explicit, user-confirmed release.
        await page.waitForTimeout(1800);
        const afterIdle = await snapshot(page, client, browserSession, seen, "protected-after-idle");
        assert.equal(afterIdle.retainedStillMounted, seen.size, `${scenario} lost protected rows during idle`);
        if (scenario === "tool") assert.equal(afterIdle.openDetails, seen.size);
        if (scenario === "preview") assert.equal(afterIdle.previewFrames, seen.size);
        console.log(JSON.stringify({ type: "sample", scenario, run, ...afterIdle }));
        if (scenario === "preview" && pauseOffscreen) {
          await page.evaluate(() => {
            const pane = document.querySelector(".conversation");
            pane.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
            pane.scrollTop = 0;
          });
          await page.evaluate(frames);
          await page.locator(".topbar-more summary").click();
          page.once("dialog", (dialog) => dialog.accept());
          const pauseStarted = performance.now();
          await page.getByRole("button", { name: "Pause offscreen static previews", exact: true }).click();
          await page.waitForFunction((count) => document.querySelectorAll('.rich-code-preview[data-paused="true"]').length === count && document.querySelectorAll(".rich-code-preview iframe").length === 0, seen.size, { timeout: 20000 });
          await page.evaluate(frames);
          const pauseMs = round(performance.now() - pauseStarted);
          const paused = await snapshot(page, client, browserSession, seen, "after-offscreen-pause");
          assert.equal(paused.retainedStillMounted, seen.size, "pausing must preserve the retained messages");
          assert.equal(paused.pausedPreviews, seen.size);
          assert.equal(paused.previewFrames, 0);
          console.log(JSON.stringify({ type: "sample", scenario, run, pauseMs, ...paused }));
          if (pauseSettleMs > 0) {
            await page.waitForTimeout(pauseSettleMs);
            const settled = await snapshot(page, client, browserSession, seen, "after-pause-settle");
            assert.equal(settled.retainedStillMounted, seen.size);
            assert.equal(settled.pausedPreviews, seen.size);
            assert.equal(settled.previewFrames, 0);
            console.log(JSON.stringify({ type: "sample", scenario, run, delayMs: pauseSettleMs, ...settled }));
          }
        }
        page.once("dialog", (dialog) => dialog.accept());
        const releaseStarted = performance.now();
        await page.getByRole("button", { name: "Release all retained views" }).click();
        await page.waitForFunction((ids) => {
          const mounted = new Set([...document.querySelectorAll(".messages > [data-message-id]")].map((row) => row.dataset.messageId));
          return ids.filter((id) => mounted.has(id)).length < ids.length / 2;
        }, [...seen], { timeout: 20000 });
        await page.evaluate(frames);
        const releaseMs = round(performance.now() - releaseStarted);
        const released = await snapshot(page, client, browserSession, seen, "after-explicit-release");
        assert.ok(released.retainedStillMounted < seen.size / 2, "explicit release did not discard most offscreen rows");
        console.log(JSON.stringify({ type: "sample", scenario, run, releaseMs, ...released }));
        if (scenario === "preview" && previewReleaseDelayMs > 0) {
          // A few previews can remain mounted in the current viewport after
          // unpinning. Move to untouched messages before sampling zero frames.
          await page.evaluate(() => {
            const pane = document.querySelector(".conversation");
            pane.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
            pane.scrollTop = 0;
          });
          await page.waitForFunction(() => document.querySelectorAll(".rich-code-preview iframe").length === 0, null, { timeout: 20000 });
          const away = await snapshot(page, client, browserSession, seen, "after-release-away");
          assert.equal(away.previewFrames, 0);
          console.log(JSON.stringify({ type: "sample", scenario, run, ...away }));
          await page.waitForTimeout(previewReleaseDelayMs);
          const delayed = await snapshot(page, client, browserSession, seen, "after-release-delay");
          assert.equal(delayed.previewFrames, 0);
          console.log(JSON.stringify({ type: "sample", scenario, run, delayMs: previewReleaseDelayMs, ...delayed }));
        }
      }
      await context.close();
    } finally { await browser.close(); }
  }
}
