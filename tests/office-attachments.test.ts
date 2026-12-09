import { describe, expect, it } from "vitest";
import { readAttachment } from "../src/attachments";
import { extractDocx, extractXlsx } from "../src/office-extract";
import { validBackup } from "../src/data-contracts";
import { defaultSettings } from "../src/types";
import { planBackupExport, readBackupFile } from "../src/backup";
import { docx, xlsx, zip } from "./office-fixtures.mjs";

describe("Office attachments", () => {
  it("reads Word paragraphs, tabs, breaks and entities from stored and deflated ZIP entries", async () => {
    for (const deflate of [false, true])
      expect(await extractDocx(docx({ deflate }))).toBe(
        "Hello & world\tA\nB\nSecond 😀",
      );
  });
  it("reads shared, inline and numeric cells as quoted CSV", async () => {
    expect(await extractXlsx(xlsx({ deflate: true }))).toBe(
      '# Sheet: Sales & Co\n"One, two",,"Quote ""and""\nline"\n,42',
    );
  });
  it("rejects corrupt ZIPs and excessive declared or actual output", async () => {
    await expect(extractDocx(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    const tooMany = docx();
    tooMany.writeUInt16LE(2001, tooMany.length - 12);
    tooMany.writeUInt16LE(2001, tooMany.length - 14);
    await expect(extractDocx(tooMany)).rejects.toThrow();
    await expect(
      extractDocx(docx({ declaredSize: 13 * 1024 * 1024 })),
    ).rejects.toThrow();
    const inflated = zip(
      { "word/document.xml": "x".repeat(1024 * 1024) },
      { deflate: true, declaredSize: 10 },
    );
    await expect(extractDocx(inflated)).rejects.toThrow();
  });
  it("limits the total number of worksheet rows", async () => {
    const workbook = zip({
      "xl/workbook.xml": '<workbook><sheet name="Rows" r:id="r1"/></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships><Relationship Id="r1" Target="xl/worksheets/sheet.xml"/></Relationships>',
      "xl/worksheets/sheet.xml": `<worksheet>${'<row><c r="A1"><v>1</v></c></row>'.repeat(5001)}</worksheet>`,
    });
    const result = await extractXlsx(workbook);
    expect(result.split("\n")).toHaveLength(5002);
    expect(result).toMatch(/\[rows truncated\]$/);
  });
  it("caps extracted text and accepts its backup alongside legacy text", async () => {
    const data = zip({
      "word/document.xml": `<w:document><w:p><w:t>${"a".repeat(100_100)}</w:t></w:p></w:document>`,
    });
    const file = await readAttachment(new File([data], "long.docx"));
    expect(file.data).toHaveLength(100_000);
    expect(file.data).toMatch(/\[Text truncated\]$/);
    const chat = {
      id: "c",
      title: "Test",
      updatedAt: 1,
      draft: "",
      messages: [],
      draftAttachments: [
        file,
        {
          id: "old",
          name: "old.txt",
          mime: "text/plain",
          size: 3,
          data: "old",
        },
      ],
    };
    expect(
      validBackup({
        version: 1,
        conversations: [chat],
        settings: defaultSettings,
      }),
    ).toBe(true);
    const plan = planBackupExport([chat], defaultSettings);
    expect(
      (await readBackupFile(plan.groups[0].blob)).conversations[0]
        .draftAttachments,
    ).toEqual(chat.draftAttachments);
  });
});
