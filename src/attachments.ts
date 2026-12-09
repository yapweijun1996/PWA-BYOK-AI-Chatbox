import { id } from "./types";
import type { Attachment } from "./types";
import { extractDocx, extractXlsx } from "./office-extract";
import { extractPdf, pdfNoText } from "./pdf-extract";

export const attachmentByteLimit = 5 * 1024 * 1024;
const imageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export function isImageAttachment(file: Attachment) {
  const mime = file.mime.toLowerCase();
  const prefix = `data:${mime};base64,`;
  return imageTypes.includes(mime) &&
    file.data.slice(0, prefix.length).toLowerCase() === prefix;
}

async function readImage(file: File, mime: string): Promise<string> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = new TextDecoder().decode(bytes);
  const matchesMime =
    mime === "image/png"
      ? [137, 80, 78, 71, 13, 10, 26, 10].every(
          (byte, index) => bytes[index] === byte,
        )
      : mime === "image/jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : mime === "image/gif"
          ? /^GIF8[79]a/.test(header)
          : header.startsWith("RIFF") &&
            String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  const unreadable = `${file.name}: this image could not be read.`;
  if (!matchesMime) throw new Error(unreadable);
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(unreadable));
    reader.readAsDataURL(file);
  });
  const image = new Image();
  image.src = data;
  await image.decode().catch(() => {
    throw new Error(unreadable);
  });
  return data;
}

const documentTypes = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;
const textLimit = 100_000;
const truncationNote = "\n[Text truncated]";

export async function readAttachment(file: File): Promise<Attachment> {
  const extension = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
  const kind =
    extension === "docx" || extension === "xlsx" || extension === "pdf"
      ? extension
      : undefined;
  const mime =
    file.type === "application/json" ||
    (!file.type && /\.(txt|md|csv|json)$/i.test(file.name))
      ? "text/plain"
      : file.type;
  const isText = mime.startsWith("text/");
  if (!kind && !isText && !imageTypes.includes(mime))
    throw new Error(`${file.name}: use an image, text, PDF, DOCX, or XLSX file.`);
  if (file.size > attachmentByteLimit)
    throw new Error(`${file.name}: files must be 5 MB or smaller.`);
  if (kind) {
    let data: string;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      data = await (kind === "docx"
        ? extractDocx(bytes)
        : kind === "xlsx"
          ? extractXlsx(bytes)
          : extractPdf(bytes, textLimit));
    } catch (error) {
      if (error instanceof Error && error.message === pdfNoText)
        throw new Error(
          `${file.name}: this PDF has no selectable text (it may be scanned).`,
        );
      throw new Error(`${file.name}: this document could not be read.`);
    }
    if (data.length > textLimit) {
      let end = textLimit - truncationNote.length;
      if (/[\uD800-\uDBFF]/.test(data[end - 1])) end--;
      data = data.slice(0, end) + truncationNote;
    }
    return {
      id: id(),
      name: file.name,
      mime: "text/plain",
      sourceMime: documentTypes[kind],
      size: file.size,
      data,
    };
  }
  const data = isText ? await file.text() : await readImage(file, mime);
  return { id: id(), name: file.name, mime, size: file.size, data };
}
