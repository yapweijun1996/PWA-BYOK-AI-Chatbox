const maxEntryBytes = 12 * 1024 * 1024;
const maxTotalBytes = 32 * 1024 * 1024;
const invalid = () => new Error("Invalid or unsupported document.");

/** Read only central-directory entries, bounding actual streamed output as well as metadata. */
function openZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === bytes.length) {
      end = i;
      break;
    }
  }
  if (end < 0 || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10))
    throw invalid();
  const count = u16(end + 10),
    directorySize = u32(end + 12),
    directory = u32(end + 16);
  if (count > 2000 || directory + directorySize > end) throw invalid();
  const entries = new Map<
    string,
    {
      method: number;
      flags: number;
      packed: number;
      size: number;
      local: number;
    }
  >();
  const decoder = new TextDecoder();
  let offset = directory,
    total = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > directory + directorySize || u32(offset) !== 0x02014b50)
      throw invalid();
    const nameLength = u16(offset + 28),
      extra = u16(offset + 30),
      comment = u16(offset + 32);
    const next = offset + 46 + nameLength + extra + comment;
    if (next > directory + directorySize) throw invalid();
    const name = decoder.decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength),
    );
    if (entries.has(name)) throw invalid();
    entries.set(name, {
      method: u16(offset + 10),
      flags: u16(offset + 8),
      packed: u32(offset + 20),
      size: u32(offset + 24),
      local: u32(offset + 42),
    });
    offset = next;
  }
  if (offset !== directory + directorySize) throw invalid();
  return async (name: string): Promise<string | null> => {
    const entry = entries.get(name);
    if (!entry) return null;
    const { local, packed, size, method, flags } = entry;
    if (
      size > maxEntryBytes ||
      total + size > maxTotalBytes ||
      flags & 1 ||
      (method !== 0 && method !== 8)
    )
      throw invalid();
    if (local + 30 > directory || u32(local) !== 0x04034b50) throw invalid();
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + packed > directory || (method === 0 && packed !== size))
      throw invalid();
    let data: Uint8Array;
    if (method === 0) data = bytes.subarray(start, start + packed);
    else {
      const stream = new Blob([bytes.slice(start, start + packed)])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          length += chunk.value.length;
          if (
            length > maxEntryBytes ||
            length > size ||
            total + length > maxTotalBytes
          )
            throw invalid();
          chunks.push(chunk.value);
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      }
      data = new Uint8Array(length);
      let at = 0;
      for (const chunk of chunks) {
        data.set(chunk, at);
        at += chunk.length;
      }
    }
    if (data.length !== size) throw invalid();
    total += data.length;
    return decoder.decode(data);
  };
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const decode = (text: string) =>
  text.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (_, code: string) => {
      if (code[0] !== "#") return entities[code.toLowerCase()];
      const n =
        code[1].toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : Number(code.slice(1));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : "";
    },
  );
const attr = (tag: string, name: string) =>
  new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];
const textOf = (xml: string) =>
  [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t\s*>/g)]
    .map((m) => decode(m[1]))
    .join("");

export async function extractDocx(data: Uint8Array): Promise<string> {
  const read = openZip(data),
    xml = await read("word/document.xml");
  if (!xml || !/<w:document\b/.test(xml)) throw invalid();
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p\s*>/g)]
    .map((m) =>
      textOf(
        m[1]
          .replace(/<w:tab\b[^>]*\/>/g, "<w:t>\t</w:t>")
          .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "<w:t>\n</w:t>"),
      ),
    )
    .join("\n");
}

function sheetPath(target: string): string | null {
  const parts = (
    target.startsWith("/")
      ? target.slice(1)
      : target.startsWith("xl/")
        ? target
        : `xl/${target}`
  ).split("/");
  const result: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      if (!result.length) return null;
      result.pop();
    } else if (part && part !== ".") result.push(part);
  }
  const path = result.join("/");
  return path.startsWith("xl/") ? path : null;
}
const csv = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
export async function extractXlsx(data: Uint8Array): Promise<string> {
  const read = openZip(data),
    workbook = await read("xl/workbook.xml");
  if (!workbook || !/<(?:\w+:)?workbook\b/.test(workbook)) throw invalid();
  const relations = (await read("xl/_rels/workbook.xml.rels")) ?? "";
  const rels = new Map(
    [...relations.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map((m) => [
      attr(m[0], "Id"),
      attr(m[0], "Target"),
    ]),
  );
  const shared = [
    ...((await read("xl/sharedStrings.xml")) ?? "").matchAll(
      /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g,
    ),
  ].map((m) => textOf(m[1]));
  const out: string[] = [];
  let rows = 0,
    length = 0;
  for (const sheet of [...workbook.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)].slice(
    0,
    20,
  )) {
    const target = rels.get(attr(sheet[0], "r:id"));
    const path = target && sheetPath(decode(target));
    const xml = path && (await read(path));
    if (!xml) continue;
    out.push(`# Sheet: ${decode(attr(sheet[0], "name") ?? "Sheet")}`);
    for (const row of xml.matchAll(
      /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g,
    )) {
      if (rows >= 5000) {
        out.push("[rows truncated]");
        return out.join("\n");
      }
      rows++;
      const cells: string[] = [];
      for (const cell of row[1].matchAll(
        /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
      )) {
        const ref = attr(cell[1], "r") ?? "";
        const letters = /^([A-Z]+)\d+$/i.exec(ref)?.[1].toUpperCase();
        if (!letters) continue;
        let col = 0;
        for (const char of letters) col = col * 26 + char.charCodeAt(0) - 64;
        if (col < 1 || col > 16384) continue;
        const type = attr(cell[1], "t"),
          body = cell[2] ?? "";
        const value = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(
          body,
        )?.[1];
        cells[col - 1] =
          type === "inlineStr"
            ? textOf(body)
            : value === undefined
              ? ""
              : type === "s"
                ? (shared[Number(value)] ?? "")
                : type === "b"
                  ? value === "1"
                    ? "TRUE"
                    : "FALSE"
                  : decode(value);
      }
      const line = Array.from(cells, (cell) => csv(cell ?? "")).join(",");
      out.push(line);
      length += line.length + 1;
      if (length > 100_000) return out.join("\n");
    }
  }
  return out.join("\n");
}
