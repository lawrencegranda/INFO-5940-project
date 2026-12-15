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
  /<(?:w|a):t(?:\s[^>]*)?>([\s\S]*?)<\/(?:w|a):t>|<(?:w:br|w:cr|a:br)(?:\s[^>]*)?\/>|<w:tab(?:\s[^>]*)?\/>/gi;

function paragraphText(xml: string): string {
  let text = "";
  for (const match of xml.matchAll(TOKEN)) {
    if (match[1] !== undefined) text += decodeXml(match[1]);
    else if (/^<w:tab/i.test(match[0])) text += "\t";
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

function pptxText(members: Entry[]): string {
  const slides = members
    .filter((entry) => slideNumber(entry.name) > 0)
    .sort((left, right) => slideNumber(left.name) - slideNumber(right.name));
  const sections: string[] = [];
  for (const [index, slide] of slides.entries()) {
    const xml = new TextDecoder("utf-8").decode(slide.data);
    const paragraphs = xml.split(/<\/a:p>/);
    const lines: string[] = [];
    for (const paragraph of paragraphs) {
      const text = paragraphText(paragraph);
      if (text !== "") lines.push(text);
    }
    if (lines.length === 0) continue;
    sections.push(`Slide ${index + 1}\n${lines.join("\n")}`);
  }
  return sections.join("\n\n");
}

function made(text: string): ReaderResult {
  if (text.trim() === "") {
    return { status: "failed", passages: [], omissions: [], reason: "The file has no text." };
  }
  return {
    status: "success",
    passages: splitPassages(text),
    omissions: [],
    reason: null,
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
  const members = readEntries(bytes, (entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry));
  return members === null ? unreadable() : made(pptxText(members));
}
