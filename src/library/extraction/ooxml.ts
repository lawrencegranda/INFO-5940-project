// Word and PowerPoint readers. Both formats are ZIP archives of XML; this
// module unpacks only the members that hold text, in memory, with hard size
// limits so a crafted file cannot exhaust memory. Nothing leaves the machine.
import { inflateRawSync } from "node:zlib";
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

    if (!wanted(member)) continue;
    // Zip64 sizes and data descriptors are not needed by course files; skip
    // rather than guess at sizes that did not fit in 32 bits.
    if (compressedSize === 0xffffffff || size === 0xffffffff) continue;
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
      continue;
    }
    if (data.length > MAX_ENTRY_BYTES || total + data.length > MAX_TOTAL_BYTES) return null;
    total += data.length;
    entries.push({ name: member, data });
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

function docxText(members: Entry[]): string {
  const body = members.find((entry) => entry.name === "word/document.xml");
  if (!body) return "";
  let xml = new TextDecoder("utf-8").decode(body.data);
  // Keep paragraph boundaries; a cell ends a line and a row separates lines.
  xml = xml.replace(/<\/w:tc>/g, "\t").replace(/<\/w:tr>/g, "\n");
  const paragraphs = xml.split(/<\/w:p>/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const text = paragraphText(paragraph);
    if (text !== "") lines.push(text);
  }
  return lines.join("\n");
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

function tagTexts(xml: string): string {
  let text = "";
  for (const match of xml.matchAll(/<t(?:\s[^>]*)?\/>|<t(?:\s[^>/]*)?>([\s\S]*?)<\/t>/g)) {
    if (match[1] !== undefined) text += decodeXml(match[1]);
  }
  return text;
}

function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) => tagTexts(match[1]));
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

function columnIndex(reference: string): number {
  const letters = /^[A-Z]+/i.exec(reference)?.[0]?.toUpperCase() ?? "";
  // XFD is three letters. Anything longer is past Excel's last column.
  if (letters.length === 0 || letters.length > 3) return -1;
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

type Sheet = { name: string; path: string | null };

function workbookSheets(members: Entry[]): Sheet[] {
  const workbook = members.find((entry) => entry.name === "xl/workbook.xml");
  const rels = members.find((entry) => entry.name === "xl/_rels/workbook.xml.rels");
  const targets = new Map<string, string>();
  if (rels) {
    const xml = new TextDecoder("utf-8").decode(rels.data);
    for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attribute(match[0], "Id");
      const target = attribute(match[0], "Target");
      if (id && target) targets.set(id, partPath(target));
    }
  }
  const sheets: Sheet[] = [];
  if (workbook) {
    const xml = new TextDecoder("utf-8").decode(workbook.data);
    for (const match of xml.matchAll(/<sheet\b[^>]*>/g)) {
      const name = attribute(match[0], "name") ?? "Sheet";
      const id = attribute(match[0], "r:id");
      sheets.push({ name, path: id ? (targets.get(id) ?? null) : null });
    }
  }
  if (sheets.length > 0) return sheets;
  // No usable workbook index: fall back to every worksheet in name order.
  return members
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((entry) => ({ name: entry.name.replace(/^.*\/|\.xml$/g, ""), path: entry.name }));
}

function cellText(attributes: string, inner: string, shared: string[]): string {
  const type = attribute(attributes, "t") ?? "";
  if (type === "inlineStr") return tagTexts(inner);
  const value = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1];
  if (value === undefined) return "";
  if (type === "s") return shared[Number(value)] ?? "";
  if (type === "b") return value === "1" ? "TRUE" : "FALSE";
  return decodeXml(value);
}

function sheetRows(xml: string, shared: string[], budget: SheetBudget): string[] {
  const lines: string[] = [];
  for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const values: string[] = [];
    let stop = false;
    for (const cell of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if ((budget.cells += 1) > MAX_CELLS) {
        budget.capped = true;
        stop = true;
        break;
      }
      const reference = attribute(cell[1], "r");
      const text = cellText(cell[1], cell[2] ?? "", shared);
      // A cell with no address continues the row. A letter past Z is not a
      // column, so the position already kept is the address.
      const at = reference === null ? values.length : columnIndex(reference);
      if (at < 0 || at >= EXCEL_COLUMNS) {
        budget.skipped = true;
        continue;
      }
      // A cell to the left of one already kept would shrink the budget if its
      // gap were subtracted. Leave it out instead of refunding that space.
      if (at < values.length) {
        budget.reordered = true;
        continue;
      }
      const gap = at - values.length;
      // Count the gap and the cell text before either is kept. A shared
      // string longer than the budget never becomes part of the reading copy.
      if (budget.laidOut + gap + 1 > MAX_LAID_OUT || budget.chars + gap + text.length > MAX_TEXT) {
        budget.capped = true;
        stop = true;
        break;
      }
      while (values.length < at) values.push("");
      values[at] = text;
      budget.laidOut += gap + 1;
      budget.chars += gap + text.length;
    }
    while (values.length > 0 && values[values.length - 1] === "") values.pop();
    if (values.length > 0) lines.push(values.join("\t"));
    if (stop) break;
  }
  return lines;
}

function xlsxText(members: Entry[]): {
  text: string; capped: boolean; skipped: boolean; reordered: boolean;
} {
  const sharedEntry = members.find((entry) => entry.name === "xl/sharedStrings.xml");
  const shared = sharedEntry
    ? sharedStrings(new TextDecoder("utf-8").decode(sharedEntry.data))
    : [];
  const sections: string[] = [];
  const budget: SheetBudget = {
    cells: 0, laidOut: 0, chars: 0, capped: false, skipped: false, reordered: false,
  };
  for (const sheet of workbookSheets(members)) {
    if (budget.capped) break;
    const entry = sheet.path ? members.find((member) => member.name === sheet.path) : undefined;
    if (!entry) continue;
    const lines = sheetRows(new TextDecoder("utf-8").decode(entry.data), shared, budget);
    if (lines.length === 0) continue;
    sections.push(`${sheet.name}\n${lines.join("\n")}`);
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
  note: { capped?: boolean; skipped?: boolean; reordered?: boolean } = {},
): ReaderResult {
  const notes: string[] = [];
  if (note.skipped) notes.push("A cell past column XFD was left out.");
  if (note.reordered) notes.push("A repeated or out-of-order cell was left out.");
  if (note.capped) notes.push("Reading stopped because the sheet is too large to lay out.");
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

export async function readDocx(bytes: Uint8Array): Promise<ReaderResult> {
  const members = readEntries(bytes, (entry) => entry === "word/document.xml");
  return members === null ? unreadable() : made(docxText(members));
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
  const members = readEntries(bytes, (member) =>
    member === "xl/workbook.xml" ||
    member === "xl/_rels/workbook.xml.rels" ||
    member === "xl/sharedStrings.xml" ||
    /^xl\/worksheets\/[^/]+\.xml$/.test(member)
  );
  if (members === null) return unreadable();
  const read = xlsxText(members);
  return made(read.text, read);
}
