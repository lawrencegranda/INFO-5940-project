// Office readers. Word uses Mammoth and Excel uses ExcelJS, so odd markup is
// their problem. PowerPoint stays here. Every file is unpacked with a size
// cap first, so a crafted archive cannot exhaust memory. Nothing leaves the machine.
import exceljs from "exceljs";
import JSZip from "jszip";
import mammoth from "mammoth";
import { inflateRawSync } from "node:zlib";
import type { CellValue } from "exceljs";
import { splitPassages } from "./passages.ts";
import type { ReaderResult } from "./types.ts";

// A course file is small. These caps bound a hostile archive well below the
// point where it could hurt the library process (rules 23-24).
const MAX_ENTRIES = 4096;
const MAX_ENTRY_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 96 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

type Entry = { name: string; data: Uint8Array };

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
  );
}

function name(bytes: Uint8Array, start: number, length: number): string {
  return new TextDecoder("utf-8").decode(bytes.subarray(start, start + length));
}

// The end-of-central-directory record sits at the end, after a comment of up
// to 64 KB. Find its signature, then read the central directory it points to.
function readEntries(bytes: Uint8Array, wanted: (name: string) => boolean): Entry[] | null {
  const earliest = Math.max(0, bytes.length - 0xffff - 22);
  let eocd = -1;
  for (let at = bytes.length - 22; at >= earliest; at -= 1) {
    if (u32(bytes, at) === EOCD_SIGNATURE) {
      eocd = at;
      break;
    }
  }
  if (eocd === -1) return null;
  const count = u16(bytes, eocd + 10);
  const directory = u32(bytes, eocd + 16);
  if (count === 0xffff || count > MAX_ENTRIES || directory >= bytes.length) return null;

  const entries: Entry[] = [];
  let total = 0;
  let at = directory;
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || u32(bytes, at) !== CENTRAL_SIGNATURE) return null;
    const method = u16(bytes, at + 10);
    const compressedSize = u32(bytes, at + 20);
    const size = u32(bytes, at + 24);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const localOffset = u32(bytes, at + 42);
    const member = name(bytes, at + 46, nameLength);
    at += 46 + nameLength + extraLength + commentLength;

    // Every member counts, including styles and comments the text readers
    // inflate later. Zip64 and an unknown method cannot be bounded, so the
    // file is refused rather than opened.
    if (compressedSize === 0xffffffff || size === 0xffffffff) return null;
    if (size > MAX_ENTRY_BYTES || total + size > MAX_TOTAL_BYTES) return null;
    if (localOffset + 30 > bytes.length || u32(bytes, localOffset) !== LOCAL_SIGNATURE) return null;

    const localName = u16(bytes, localOffset + 26);
    const localExtra = u16(bytes, localOffset + 28);
    const start = localOffset + 30 + localName + localExtra;
    const end = start + compressedSize;
    if (end > bytes.length) return null;
    const body = bytes.subarray(start, end);

    let data: Uint8Array;
    if (method === 0) {
      data = body;
    } else if (method === 8) {
      try {
        data = new Uint8Array(inflateRawSync(body, { maxOutputLength: MAX_ENTRY_BYTES }));
      } catch {
        return null;
      }
    } else {
      return null;
    }
    if (data.length > MAX_ENTRY_BYTES || total + data.length > MAX_TOTAL_BYTES) return null;
    total += data.length;
    if (wanted(member)) entries.push({ name: member, data });
  }
  return entries;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

// Text runs, line breaks, and tabs in document order. Everything else, such
// as formatting, is skipped; text is decoded only after it is extracted, so
// an escaped "<" in the file cannot look like markup.
const TOKEN =
  /<(?:w|a):t(?:\s[^>]*)?\/>|<(?:w|a):t(?:\s[^>/]*)?>([\s\S]*?)<\/(?:w|a):t>|<(?:w:br|w:cr|a:br)(?:\s[^>]*)?\/>|<w:tab(?:\s[^>]*)?\/>/gi;

function paragraphText(xml: string): string {
  let text = "";
  for (const match of xml.matchAll(TOKEN)) {
    if (match[1] !== undefined) text += decodeXml(match[1]);
    else if (/^<w:tab/i.test(match[0])) text += "\t";
    else if (/^<(?:w|a):t/i.test(match[0])) continue;
    else text += "\n";
  }
  return text.replace(/[ \t]+\n/g, "\n").trim();
}

function slideNumber(name: string): number {
  const match = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
  return match ? Number(match[1]) : 0;
}

function presentationOrder(members: Entry[]): string[] | null {
  const presentation = members.find((entry) => entry.name === "ppt/presentation.xml");
  const rels = members.find((entry) => entry.name === "ppt/_rels/presentation.xml.rels");
  if (!presentation || !rels) return null;
  const targets = new Map<string, string>();
  const relXml = new TextDecoder("utf-8").decode(rels.data);
  for (const match of relXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attribute(match[0], "Id");
    const target = attribute(match[0], "Target");
    if (id && target) targets.set(id, partPath(target, "ppt"));
  }
  const xml = new TextDecoder("utf-8").decode(presentation.data);
  const order: string[] = [];
  for (const match of xml.matchAll(/<p:sldId\b[^>]*>/g)) {
    const id = attribute(match[0], "r:id");
    const path = id ? targets.get(id) : undefined;
    if (path) order.push(path);
  }
  return order.length > 0 ? order : null;
}

function pptxText(members: Entry[]): { text: string; capped: boolean } {
  const order = presentationOrder(members);
  const listed = order
    ? order.flatMap((path) => {
        const entry = members.find((member) => member.name === path);
        return entry ? [entry] : [];
      })
    : members
        .filter((entry) => slideNumber(entry.name) > 0)
        .sort((left, right) => slideNumber(left.name) - slideNumber(right.name));
  const seen = new Set<string>();
  const slides = listed.filter((entry) => {
    if (seen.has(entry.name)) return false;
    seen.add(entry.name);
    return true;
  });
  const sections: string[] = [];
  let chars = 0;
  let capped = false;
  for (const [index, slide] of slides.entries()) {
    const xml = new TextDecoder("utf-8").decode(slide.data);
    const paragraphs = xml.split(/<\/a:p>/);
    const lines: string[] = [];
    for (const paragraph of paragraphs) {
      const text = paragraphText(paragraph);
      if (text !== "") lines.push(text);
    }
    if (lines.length === 0) continue;
    const block = `Slide ${index + 1}\n${lines.join("\n")}`;
    if (chars + block.length > MAX_TEXT) {
      capped = true;
      break;
    }
    chars += block.length;
    sections.push(block);
  }
  return { text: sections.join("\n\n"), capped };
}

// Excel stores text in one shared table and each cell as a small record that
// points into it. Cells keep their column position, and rows their order, so
// the reading copy looks like the sheet with tab-separated columns.
// A sparse sheet names a far column and leaves the gap empty. Those gaps are
// counted too, across every sheet: Excel stops at column XFD, and the laid-out
// cells and their text share one budget, so a few far references or a repeated
// long string cannot fill memory.
const MAX_CELLS = 200_000;
const MAX_LAID_OUT = 200_000;
const MAX_TEXT = 1_000_000;
const EXCEL_COLUMNS = 16384;

type SheetBudget = {
  cells: number;
  laidOut: number;
  chars: number;
  capped: boolean;
  skipped: boolean;
  reordered: boolean;
};

function attribute(tag: string, name: string): string | null {
  const pattern = new RegExp(
    `\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i",
  );
  const match = pattern.exec(tag);
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? null : decodeXml(value);
}

// "worksheets/sheet1.xml" as seen from xl/, or an absolute part name.
function partPath(target: string, base = "xl"): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").filter((piece) => piece !== "");
  for (const piece of target.split("/")) {
    if (piece === "..") parts.pop();
    else if (piece !== "." && piece !== "") parts.push(piece);
  }
  return parts.join("/");
}

function columnIndex(letters: string): number {
  const name = letters.toUpperCase();
  if (name.length === 0 || name.length > 3) return -1;
  let index = 0;
  for (const letter of name) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function columnLetters(index: number): string {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

// The first cell in a row sometimes has no address. ExcelJS needs one.
function addressCells(xml: string): string {
  let nextRow = 1;
  return xml.replace(/<row\b([^>]*)>([\s\S]*?)<\/row>/gi, (_row, attrs: string, inner: string) => {
    const rowMatch = /\br=(["'])(\d+)\1/.exec(attrs);
    const rowNumber = rowMatch ? Number(rowMatch[2]) : nextRow;
    const row = String(rowNumber);
    nextRow = rowNumber + 1;
    const rowAttrs = rowMatch ? attrs : `${attrs} r="${row}"`;
    let col = 0;
    const cells = inner.replace(/<c\b([^>]*?)(\/?)>/gi, (tag, cellAttrs: string, slash: string) => {
      const ref = /\br=(["'])([A-Za-z]+)(\d+)\1/.exec(cellAttrs);
      if (ref) {
        const at = columnIndex(ref[2]);
        if (at >= 0) col = at + 1;
        return tag;
      }
      const addressed = `<c r="${columnLetters(col)}${row}"${cellAttrs}${slash}>`;
      col += 1;
      return addressed;
    });
    return `<row${rowAttrs}>${cells}</row>`;
  });
}

// ExcelJS rejects a column past XFD and crashes on a self-closing text tag.
// Those are fixed in the file before it is read. The cell text itself is ExcelJS's.
// ExcelJS builds a cell for every column of a merge while it loads. Drop the
// merge list first. A merge wider than the cell budget is reported as a stop.
function dropMerges(xml: string): { xml: string; capped: boolean } {
  let capped = false;
  const next = xml.replace(/<mergeCells\b[^>]*>[\s\S]*?<\/mergeCells>/gi, (block) => {
    for (const match of block.matchAll(/\bref=(["'])([A-Z]+)(\d+):([A-Z]+)(\d+)\1/gi)) {
      const left = columnIndex(match[2]);
      const right = columnIndex(match[4]);
      const top = Number(match[3]);
      const bottom = Number(match[5]);
      if (left < 0 || right < left || bottom < top) continue;
      if ((right - left + 1) * (bottom - top + 1) > MAX_CELLS) capped = true;
    }
    return "";
  });
  return { xml: next, capped };
}

function tameXml(xml: string): { xml: string; stripped: boolean; capped: boolean } {
  let stripped = false;
  // An empty text run makes ExcelJS drop the cell's address. Drop the run.
  let next = xml.replace(
    /<r\b[^>]*>(?:\s*<rPr\b[^>]*>[\s\S]*?<\/rPr>)?\s*<t(\s[^>]*)?(?:\/>|>\s*<\/t>)\s*<\/r>/gi,
    "",
  );
  next = next.replace(/<t(\s[^>]*)?\/>/gi, "<t$1></t>");
  next = addressCells(next);
  next = next.replace(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/gi, (whole) => {
    const ref = /\br=(["'])([A-Z]+)\d+\1/i.exec(whole);
    if (!ref) return whole;
    const at = columnIndex(ref[2]);
    if (at < 0 || at >= EXCEL_COLUMNS) {
      stripped = true;
      return "";
    }
    return whole;
  });
  const merges = dropMerges(next);
  return { xml: merges.xml, stripped, capped: merges.capped };
}

async function tameWorkbook(bytes: Uint8Array): Promise<{ bytes: Uint8Array; stripped: boolean; capped: boolean }> {
  const zip = await JSZip.loadAsync(bytes);
  let stripped = false;
  let capped = false;
  let changed = false;
  const names = Object.keys(zip.files).filter((name) =>
    name === "xl/sharedStrings.xml" || /^xl\/worksheets\/[^/]+\.xml$/.test(name));
  for (const name of names) {
    const file = zip.file(name);
    if (!file) continue;
    const xml = await file.async("string");
    const tamed = tameXml(xml);
    if (tamed.xml === xml) continue;
    zip.file(name, tamed.xml);
    changed = true;
    stripped = stripped || tamed.stripped;
    capped = capped || tamed.capped;
  }
  if (!changed) return { bytes, stripped: false, capped: false };
  return { bytes: await zip.generateAsync({ type: "uint8array" }), stripped, capped };
}

function excelCellText(value: CellValue, shown: string): string {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number" || typeof value === "string") return String(value);
  if (value instanceof Date) return shown || value.toISOString();
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
    if ("result" in value && value.result != null && typeof value.result !== "object") {
      return String(value.result);
    }
    if ("text" in value && typeof value.text === "string") return value.text;
  }
  return shown;
}

function placeCell(
  values: string[],
  at: number,
  text: string,
  budget: SheetBudget,
): boolean {
  if (at < 0 || at >= EXCEL_COLUMNS) {
    budget.skipped = true;
    return false;
  }
  if (at < values.length) {
    budget.reordered = true;
    return false;
  }
  const gap = at - values.length;
  if (budget.laidOut + gap + 1 > MAX_LAID_OUT || budget.chars + gap + text.length > MAX_TEXT) {
    budget.capped = true;
    return true;
  }
  while (values.length < at) values.push("");
  values[at] = text;
  budget.laidOut += gap + 1;
  budget.chars += gap + text.length;
  return false;
}

async function xlsxFromWorkbook(bytes: Uint8Array): Promise<{
  text: string; capped: boolean; skipped: boolean; reordered: boolean;
}> {
  const workbook = new exceljs.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sections: string[] = [];
  const budget: SheetBudget = {
    cells: 0, laidOut: 0, chars: 0, capped: false, skipped: false, reordered: false,
  };
  for (const sheet of workbook.worksheets) {
    if (budget.capped) break;
    const lines: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (budget.capped) return;
      const values: string[] = [];
      let stop = false;
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (stop || budget.capped) return;
        if ((budget.cells += 1) > MAX_CELLS) {
          budget.capped = true;
          stop = true;
          return;
        }
        if (placeCell(values, colNumber - 1, excelCellText(cell.value, cell.text), budget)) stop = true;
      });
      while (values.length > 0 && values[values.length - 1] === "") values.pop();
      if (values.length > 0) lines.push(values.join("\t"));
    });
    if (lines.length > 0) sections.push(`${sheet.name}\n${lines.join("\n")}`);
  }
  return {
    text: sections.join("\n\n"),
    capped: budget.capped,
    skipped: budget.skipped,
    reordered: budget.reordered,
  };
}

function made(
  text: string,
  note: { capped?: boolean; skipped?: boolean; reordered?: boolean; limitNote?: string } = {},
): ReaderResult {
  const notes: string[] = [];
  if (note.skipped) notes.push("A cell past column XFD was left out.");
  if (note.reordered) notes.push("A repeated or out-of-order cell was left out.");
  if (note.capped) {
    notes.push(note.limitNote ?? "Reading stopped because the sheet is too large to lay out.");
  }
  const reason = notes.length > 0 ? notes.join(" ") : null;
  if (text.trim() === "") {
    return {
      status: note.capped ? "partial" : "failed",
      passages: [],
      omissions: [],
      reason: reason ?? "The file has no text.",
    };
  }
  return {
    status: note.capped ? "partial" : "success",
    passages: splitPassages(text),
    omissions: [],
    reason,
  };
}

function unreadable(): ReaderResult {
  return {
    status: "failed",
    passages: [],
    omissions: [],
    reason: "The file could not be opened; its archive is damaged.",
  };
}

// Mammoth's plain-text reader drops a line break inside a paragraph. Put a
// newline in the text instead, which stays valid inside a link.
async function withLineBreaks(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file("word/document.xml");
  if (!file) return bytes;
  const xml = await file.async("string");
  const next = xml.replace(/<w:br\b[^>]*\/>/gi, '<w:t xml:space="preserve">&#10;</w:t>');
  if (next === xml) return bytes;
  zip.file("word/document.xml", next);
  return zip.generateAsync({ type: "uint8array" });
}

export async function readDocx(bytes: Uint8Array): Promise<ReaderResult> {
  if (bytes.length > MAX_TOTAL_BYTES) return unreadable();
  // Unpack with the size cap before Mammoth inflates the document.
  const members = readEntries(bytes, (entry) => entry === "word/document.xml");
  if (members === null) return unreadable();
  try {
    const prepared = await withLineBreaks(bytes);
    const result = await mammoth.extractRawText({ buffer: Buffer.from(prepared) });
    let text = result.value.replace(/\r\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
    const capped = text.length > MAX_TEXT;
    if (capped) text = text.slice(0, MAX_TEXT);
    return made(text, {
      capped,
      limitNote: "Reading stopped because the document is too long to keep.",
    });
  } catch {
    return unreadable();
  }
}

export async function readPptx(bytes: Uint8Array): Promise<ReaderResult> {
  const members = readEntries(bytes, (entry) =>
    entry === "ppt/presentation.xml" ||
    entry === "ppt/_rels/presentation.xml.rels" ||
    /^ppt\/slides\/slide\d+\.xml$/.test(entry)
  );
  if (members === null) return unreadable();
  const read = pptxText(members);
  return made(read.text, read);
}

export async function readXlsx(bytes: Uint8Array): Promise<ReaderResult> {
  if (bytes.length > MAX_TOTAL_BYTES) return unreadable();
  const members = readEntries(bytes, (member) =>
    member === "xl/workbook.xml" ||
    member === "xl/_rels/workbook.xml.rels" ||
    member === "xl/sharedStrings.xml" ||
    /^xl\/worksheets\/[^/]+\.xml$/.test(member)
  );
  if (members === null) return unreadable();
  try {
    const tamed = await tameWorkbook(bytes);
    const read = await xlsxFromWorkbook(tamed.bytes);
    return made(read.text, {
      ...read,
      skipped: read.skipped || tamed.stripped,
      capped: read.capped || tamed.capped,
    });
  } catch {
    return unreadable();
  }
}
