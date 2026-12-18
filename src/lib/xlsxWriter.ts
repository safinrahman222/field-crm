/**
 * Minimal, dependency-free XLSX writer (REP-08).
 *
 * Why this exists: the npm-published SheetJS (`xlsx`) build has known
 * prototype-pollution and ReDoS advisories with no npm-side fix. Rather than
 * ship a vulnerable library, we emit a valid .xlsx (Office Open XML) file
 * directly: a ZIP archive (STORE method) containing the standard parts.
 *
 * Data is escaped on write, so cell values cannot inject XML/formulas.
 */

/** CRC32 lookup table (same polynomial used by the ZIP spec). */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** Compute a CRC32 checksum over a byte array. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Encode a JS string as UTF-8 bytes. */
function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** Build a ZIP archive using STORE (no compression) — valid for .xlsx readers. */
function zipStore(entries: ZipEntry[]): Blob {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8(entry.name);
    const checksum = crc32(entry.data);
    const local = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true); // local file header signature
    view.setUint16(4, 20, true); // version needed
    view.setUint16(6, 0, true); // flags
    view.setUint16(8, 0, true); // compression: store
    view.setUint16(10, 0, true); // mod time
    view.setUint16(12, 0, true); // mod date
    view.setUint32(14, checksum, true);
    view.setUint32(18, entry.data.length, true); // compressed size
    view.setUint32(22, entry.data.length, true); // uncompressed size
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true); // extra length
    local.set(nameBytes, 30);
    chunks.push(local, entry.data);

    const record = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(record.buffer);
    centralView.setUint32(0, 0x02014b50, true); // central directory signature
    centralView.setUint16(4, 20, true); // version made by
    centralView.setUint16(6, 20, true); // version needed
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, entry.data.length, true);
    centralView.setUint32(24, entry.data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true); // local header offset
    record.set(nameBytes, 46);
    central.push(record);

    offset += local.length + entry.data.length;
  }

  const centralSize = central.reduce((total, part) => total + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);

  // Concatenate into one buffer backed by a plain ArrayBuffer: newer TS DOM
  // typings require BlobPart views over ArrayBuffer (not SharedArrayBuffer).
  const parts = [...chunks, ...central, end];
  const totalLength = parts.reduce((total, part) => total + part.length, 0);
  const combined = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of parts) {
    combined.set(part, cursor);
    cursor += part.length;
  }
  return new Blob([combined.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** XML-escape a value so user data can never break the sheet markup. */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Convert a zero-based column index into Excel column letters (0 -> A). */
function columnLetter(index: number): string {
  let value = index;
  let letters = '';
  while (value >= 0) {
    letters = String.fromCharCode(65 + (value % 26)) + letters;
    value = Math.floor(value / 26) - 1;
  }
  return letters;
}

/** Build sheet1.xml. Numbers use <v>; all other values use inline strings. */
function buildSheet(columns: string[], rows: (string | number | boolean | null)[][]): string {
  const escapeCell = (value: string | number | boolean | null) => {
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="{CELL}"><v>${value}</v></c>`;
    const text = value == null ? '' : String(value);
    // Prefix a leading =/+/-/@ with an apostrophe so Excel treats it as text,
    // preventing CSV/spreadsheet formula injection from user-entered data.
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `<c r="{CELL}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safe)}</t></is></c>`;
  };

  const makeRow = (values: (string | number | boolean | null)[], rowNumber: number) => {
    const cells = values.map((value, columnIndex) =>
      escapeCell(value).replace('{CELL}', `${columnLetter(columnIndex)}${rowNumber}`),
    ).join('');
    return `<row r="${rowNumber}">${cells}</row>`;
  };

  const allRows = [columns as (string | number | boolean | null)[], ...rows];
  const body = allRows.map((row, index) => makeRow(row, index + 1)).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

/**
 * Produce a valid .xlsx workbook Blob from a header row and data rows.
 * @param columns header labels
 * @param rows matrix of cell values (already filtered by the caller)
 */
export function buildXlsx(columns: string[], rows: (string | number | boolean | null)[][]): Blob {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `</Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `</Relationships>`;

  return zipStore([
    { name: '[Content_Types].xml', data: utf8(contentTypes) },
    { name: '_rels/.rels', data: utf8(rootRels) },
    { name: 'xl/workbook.xml', data: utf8(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRels) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(buildSheet(columns, rows)) },
  ]);
}
