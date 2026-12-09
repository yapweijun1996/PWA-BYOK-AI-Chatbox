import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";
import { docx, xlsx } from "./office-fixtures.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
  await page.getByRole("button", { name: "Start a new chat" }).click();
  const form = page.locator(".composer");
  await form
    .locator('input[type="file"]')
    .setInputFiles({
      name: "word.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: docx({ deflate: true }),
    });
  await page.getByRole("button", { name: "Remove word.docx" }).waitFor();
  await page.getByRole("textbox", { name: "Message", exact: true }).evaluate(
    (element, bytes) => {
      const data = new DataTransfer();
      data.items.add(
        new File([new Uint8Array(bytes)], "sheet.xlsx", {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    [...xlsx({ deflate: true })],
  );
  await page.getByRole("button", { name: "Remove sheet.xlsx" }).waitFor();
  await form.evaluate(
    (element, bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], "dropped.docx"));
      element.dispatchEvent(
        new DragEvent("drop", {
          dataTransfer: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    [...docx()],
  );
  await page.getByRole("button", { name: "Remove dropped.docx" }).waitFor();
  const attachments = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("luma-chat");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result,
            tx = db.transaction("conversations", "readonly"),
            read = tx.objectStore("conversations").getAll();
          tx.oncomplete = () => {
            db.close();
            resolve(read.result.flatMap((chat) => chat.draftAttachments || []));
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  assert.equal(
    attachments.find((a) => a.name === "word.docx").data,
    "Hello & world\tA\nB\nSecond 😀",
  );
  assert.match(
    attachments.find((a) => a.name === "sheet.xlsx").data,
    /"One, two",,"Quote ""and""\nline"/,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: Office attachments via picker, paste and drop, persisted as extracted text",
  );
} finally {
  await browser.close();
}
