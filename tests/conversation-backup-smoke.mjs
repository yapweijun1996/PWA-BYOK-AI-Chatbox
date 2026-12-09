import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const url = process.env.TEST_BASE_URL || "http://127.0.0.1:55167/";
const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    locale: "en-US",
    acceptDownloads: true,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  const sidebar = page.locator("#chat-sidebar");
  const newChat = sidebar.getByRole("button", {
    name: "New chat",
    exact: true,
  });
  const draft = page.getByRole("textbox", { name: "Message", exact: true });
  await newChat.click();
  await draft.fill("Draft to export");
  await sidebar
    .getByRole("button", { name: "Actions for New chat", exact: true })
    .click();
  await page.getByRole("button", { name: "Rename conversation" }).click();
  await page.getByLabel("Conversation name").fill("Transfer me");
  await page.getByRole("button", { name: "Save changes" }).click();
  const openActions = sidebar.getByRole("button", {
    name: "Actions for Transfer me",
    exact: true,
  });
  await openActions.waitFor();
  await newChat.click();
  await draft.fill("Unrelated draft");

  await openActions.click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export conversation" }).click();
  const download = await downloading;
  assert.match(download.suggestedFilename(), /\.json$/);
  const buffer = Buffer.concat(
    await (await download.createReadStream()).toArray(),
  );
  const backup = JSON.parse(buffer);
  assert.equal(backup.conversations.length, 1);
  assert.equal(backup.conversations[0].title, "Transfer me");
  assert.equal(backup.conversations[0].draft, "Draft to export");
  assert.equal(backup.settings, undefined);

  const importFile = async (target, file) => {
    const choosing = target.waitForEvent("filechooser");
    await target
      .getByRole("button", { name: "Import conversation", exact: true })
      .click();
    await (
      await choosing
    ).setFiles({
      name: "conversation.json",
      mimeType: "application/json",
      buffer: file,
    });
    await target.getByRole("heading", { name: "Import preview" }).waitFor();
  };
  await importFile(page, buffer);
  await page.getByText(/1 has an existing ID/).waitFor();
  await page.getByRole("button", { name: "Import and skip conflicts" }).click();
  await page.getByText("Imported 0 conversations.", { exact: true }).waitFor();

  const updated = Buffer.from(
    JSON.stringify({
      ...backup,
      conversations: [
        { ...backup.conversations[0], draft: "Replacement draft" },
      ],
    }),
  );
  await importFile(page, updated);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Replace conflicts" }).click();
  await page.getByText("Imported conversation.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Back to chat" }).click();
  assert.equal(await draft.inputValue(), "Unrelated draft");
  await sidebar
    .getByRole("button", { name: "Transfer me", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".composer textarea").value ===
      "Replacement draft",
  );

  const restored = await browser.newPage({
    locale: "en-US",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await restored.goto(url);
  await restored.getByRole("button", { name: "Open menu" }).click();
  await importFile(restored, buffer);
  await restored.getByText(/0 have an existing ID/).waitFor();
  await restored
    .getByRole("button", { name: "Import and skip conflicts" })
    .click();
  await restored.getByText("Imported conversation.", { exact: true }).waitFor();
  await restored.getByRole("button", { name: "Back to chat" }).click();
  assert.equal(
    await restored
      .getByRole("textbox", { name: "Message", exact: true })
      .inputValue(),
    "Draft to export",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Conversation backup smoke passed (download, skip, replace, restore)",
  );
} finally {
  await browser.close();
}
