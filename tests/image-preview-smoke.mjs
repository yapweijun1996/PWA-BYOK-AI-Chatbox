import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const url = process.env.TEST_BASE_URL || "http://127.0.0.1:55167/";
const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
});
try {
  for (const width of [390, 1440]) {
    const mobile = width === 390;
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 900 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: mobile ? "reduce" : "no-preference",
      locale: "en-US",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    const data = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 1000;
      const context = canvas.getContext("2d");
      return ["#4488cc", "#55aa99"].map((color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, canvas.width, canvas.height);
        return canvas.toDataURL();
      });
    });
    const image = (name, index) => ({
      id: name,
      name,
      mime: "image/png",
      size: Buffer.from(data[index].split(",")[1], "base64").length,
      data: data[index],
    });
    const files = (prefix) => [
      image(`${prefix}-one.png`, 0),
      {
        id: "notes",
        name: "notes.txt",
        mime: "text/plain",
        size: 5,
        data: "notes",
      },
      image(`${prefix}-two.png`, 1),
    ];
    if (mobile) await page.getByRole("button", { name: "Open menu" }).click();
    await page
      .locator("#chat-sidebar")
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    await page.getByRole("button", { name: "Local data", exact: true }).click();
    await page.locator('input[accept="application/json,.json"]').setInputFiles({
      name: "images.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          conversations: [
            {
              id: "images",
              title: "Image attachments",
              updatedAt: 1,
              draft: "",
              draftAttachments: files("draft"),
              messages: [
                {
                  id: "sent",
                  role: "user",
                  content: "Sent attachments",
                  createdAt: 1,
                  attachments: files("sent"),
                },
              ],
            },
          ],
        }),
      ),
    });
    await page
      .getByRole("button", { name: "Import and skip conflicts" })
      .click();
    await page.getByRole("button", { name: "Back to chat" }).click();
    const viewer = page.getByRole("dialog", {
      name: "Image preview",
      exact: true,
    });
    for (const prefix of ["sent", "draft"]) {
      const first = `${prefix}-one.png`;
      const second = `${prefix}-two.png`;
      const opener = page.getByRole("button", {
        name: `Preview ${first}`,
        exact: true,
      });
      if (mobile) {
        assert.ok((await opener.boundingBox()).width >= 44);
        await opener.tap();
      } else {
        await opener.press("Enter");
      }
      await viewer.getByText(`1/2 · ${first}`, { exact: true }).waitFor();
      const picture = viewer.getByRole("img", { name: first, exact: true });
      assert.equal(await picture.getAttribute("src"), data[0]);
      const zoomIn = viewer.getByRole("button", {
        name: "Zoom in",
        exact: true,
      });
      const fit = viewer.getByRole("button", {
        name: "Fit image",
        exact: true,
      });
      await zoomIn.and(viewer.locator('[aria-disabled="false"]')).waitFor();
      const initial = await picture.boundingBox();
      await zoomIn.click();
      assert.ok((await picture.boundingBox()).width > initial.width);
      await page.keyboard.press("-");
      assert.equal((await picture.boundingBox()).width, initial.width);
      await page.keyboard.press("+");
      assert.ok((await picture.boundingBox()).width > initial.width);

      const stage = viewer.locator(".image-preview-stage");
      const pane = await stage.boundingBox();
      const center = {
        x: pane.x + pane.width / 2,
        y: pane.y + pane.height / 2,
      };
      const before = await stage.evaluate((element) => element.scrollLeft);
      await page.mouse.move(center.x, center.y);
      await page.mouse.down();
      await page.mouse.move(center.x - 30, center.y, { steps: 3 });
      await page.mouse.up();
      assert.ok(
        (await stage.evaluate((element) => element.scrollLeft)) > before,
      );

      await fit.click();
      assert.equal((await picture.boundingBox()).width, initial.width);
      await page.keyboard.down("Control");
      await page.mouse.move(center.x, center.y);
      await page.mouse.wheel(0, -100);
      await page.keyboard.up("Control");
      await viewer.locator(".image-preview-stage[data-zoomed]").waitFor();
      assert.ok((await picture.boundingBox()).width > initial.width);
      assert.equal(await page.evaluate(() => visualViewport.scale), 1);

      if (prefix === "sent") {
        await viewer.getByRole("button", { name: "Next image" }).click();
      } else {
        await page.keyboard.press("ArrowRight");
      }
      await viewer.getByText(`2/2 · ${second}`, { exact: true }).waitFor();
      assert.equal(await stage.getAttribute("data-zoomed"), null);
      await page.keyboard.press("ArrowLeft");
      await viewer.getByText(`1/2 · ${first}`, { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await viewer.waitFor({ state: "hidden" });
      assert.ok(
        await opener.evaluate((element) => document.activeElement === element),
      );

      await opener.click();
      await viewer.waitFor();
      assert.equal(
        await viewer.evaluate((element) => element.matches(":modal")),
        true,
      );
      await page.mouse.click(1, 1);
      await viewer.waitFor({ state: "hidden" });
      assert.ok(
        await opener.evaluate((element) => document.activeElement === element),
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Image preview smoke passed at ${width}px (sent and draft)`);
  }
} finally {
  await browser.close();
}
