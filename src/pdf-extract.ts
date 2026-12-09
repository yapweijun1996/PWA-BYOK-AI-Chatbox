// PDF text extraction in the browser. pdf.js is loaded on demand so it stays out of the main chunk.
const invalid = () => new Error("Invalid or unsupported document.");
export const pdfNoText = "PDF_NO_TEXT";

export async function extractPdf(data: Uint8Array, limit = 100_000): Promise<string> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
  });
  let document;
  try {
    document = await task.promise;
  } catch {
    throw invalid();
  }
  try {
    const pages: string[] = [];
    let length = 0;
    for (let number = 1; number <= document.numPages && length <= limit; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str + (item.hasEOL ? "\n" : "");
      }
      text = text.replace(/[ \t]+\n/g, "\n").trim();
      pages.push(text);
      length += text.length + 2;
      page.cleanup();
    }
    const result = pages.join("\n\n").trim();
    if (!result) throw new Error(pdfNoText);
    return result;
  } finally {
    await task.destroy();
  }
}
