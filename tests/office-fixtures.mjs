import { deflateRawSync } from "node:zlib";

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function zip(files, { deflate = false, declaredSize } = {}) {
  const local = [],
    central = [];
  let offset = 0;
  for (const [name, source] of Object.entries(files)) {
    const filename = Buffer.from(name),
      data = Buffer.from(source);
    const packed = deflate ? deflateRawSync(data) : data;
    const head = Buffer.alloc(30),
      directory = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(deflate ? 8 : 0, 8);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(declaredSize ?? data.length, 22);
    head.writeUInt16LE(filename.length, 26);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(deflate ? 8 : 0, 10);
    directory.writeUInt32LE(crc32(data), 16);
    directory.writeUInt32LE(packed.length, 20);
    directory.writeUInt32LE(declaredSize ?? data.length, 24);
    directory.writeUInt16LE(filename.length, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(head, filename, packed);
    central.push(directory, filename);
    offset += head.length + filename.length + packed.length;
  }
  const dir = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}
export const docx = (options) =>
  zip(
    {
      "word/document.xml":
        "<w:document><w:body><w:p><w:r><w:t>Hello &amp; world</w:t><w:tab/><w:t>A</w:t><w:br/><w:t>B</w:t></w:r></w:p><w:p><w:r><w:t>Second &#x1F600;</w:t></w:r></w:p></w:body></w:document>",
    },
    options,
  );
export const xlsx = (options) =>
  zip(
    {
      "xl/workbook.xml":
        '<workbook><sheets><sheet name="Sales &amp; Co" r:id="r1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml": "<sst><si><t>One, two</t></si></sst>",
      "xl/worksheets/sheet1.xml":
        '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Quote &quot;and&quot;&#10;line</t></is></c></row><row><c r="B2"><v>42</v></c></row></sheetData></worksheet>',
    },
    options,
  );
