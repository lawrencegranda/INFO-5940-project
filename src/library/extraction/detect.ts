import type { Detection } from "./types.ts";

// Picks a reader from the leading bytes. The file name is never consulted.
const SNIFF_LENGTH = 1024;

const UTF8_BOM = [0xef, 0xbb, 0xbf];

type Signature = { kind: string; matches: (bytes: Uint8Array) => boolean };

function startsWith(bytes: Uint8Array, prefix: number[], offset = 0): boolean {
  if (bytes.length < offset + prefix.length) return false;
  return prefix.every((value, index) => bytes[offset + index] === value);
}

function ascii(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}

// Known formats with no reader in the MVP (US-05, US-06). Naming them gives
// the library screen a plain reason.
const UNSUPPORTED_SIGNATURES: Signature[] = [
  { kind: "PNG image", matches: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47]) },
  { kind: "JPEG image", matches: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  { kind: "GIF image", matches: (b) => startsWith(b, ascii("GIF8")) },
  {
    kind: "WebP image",
    matches: (b) => startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WEBP"), 8),
  },
  {
    kind: "TIFF image",
    matches: (b) =>
      startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a]),
  },
  {
    kind: "WAV audio",
    matches: (b) => startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WAVE"), 8),
  },
  { kind: "MP3 audio", matches: (b) => startsWith(b, ascii("ID3")) },
  { kind: "MP4 or MOV video", matches: (b) => startsWith(b, ascii("ftyp"), 4) },
];

// Word, PowerPoint, and Excel files are ZIP archives whose member names say
// what they are. Those names are plain ASCII in the archive, so detection can
// read them without unpacking anything, on the server or in the browser.
const ZIP_KIND = "ZIP archive (including Word, PowerPoint, and Excel files)";

export type OfficeFormat = "docx" | "pptx" | "xlsx";

const OFFICE_MARKERS: Array<[OfficeFormat, string]> = [
  ["docx", "word/document.xml"],
  ["pptx", "ppt/presentation.xml"],
  ["xlsx", "xl/workbook.xml"],
];

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
  );
}

// The marker counts only when it is a ZIP member name. A note inside a file
// that happens to mention word/document.xml is not a Word file.
function isZipMemberName(bytes: Uint8Array, start: number, length: number): boolean {
  if (start >= 30 && u32(bytes, start - 30) === LOCAL_SIGNATURE && u16(bytes, start - 4) === length) {
    return true;
  }
  return start >= 46 && u32(bytes, start - 46) === CENTRAL_SIGNATURE && u16(bytes, start - 18) === length;
}

export function detectOffice(bytes: Uint8Array): OfficeFormat | null {
  const needles = OFFICE_MARKERS.map(([format, marker]) => ({ format, needle: ascii(marker) }));
  // One pass over the file for all three markers: the first bytes differ
  // ("word/", "ppt/", "xl/"), so each position rules out two of them at once.
  for (let start = 0; start < bytes.length; start += 1) {
    for (const { format, needle } of needles) {
      if (bytes[start] !== needle[0]) continue;
      if (start + needle.length > bytes.length) continue;
      if (!needle.every((value, index) => bytes[start + index] === value)) continue;
      if (isZipMemberName(bytes, start, needle.length)) return format;
    }
  }
  return null;
}

// Tags that mark HTML when they open the document, after whitespace and
// comments. Follows the HTML pattern list of the WHATWG MIME Sniffing Standard.
const HTML_OPENINGS = [
  "<!doctype html",
  "<html",
  "<head",
  "<script",
  "<iframe",
  "<h1",
  "<div",
  "<font",
  "<table",
  "<a",
  "<style",
  "<title",
  "<b",
  "<body",
  "<br",
  "<p",
];

function isTagEnd(character: string | undefined): boolean {
  return character === undefined || character === " " || character === ">" ||
    character === "\t" || character === "\n" || character === "\r" || character === "\f";
}

function looksLikeHtml(sample: Uint8Array): boolean {
  let text = new TextDecoder("utf-8").decode(sample).toLowerCase();
  for (;;) {
    text = text.trimStart();
    if (!text.startsWith("<!--")) break;
    const close = text.indexOf("-->");
    if (close === -1) return false;
    text = text.slice(close + 3);
  }
  return HTML_OPENINGS.some(
    (opening) => text.startsWith(opening) && isTagEnd(text[opening.length]),
  );
}

// A binary data byte, as the WHATWG MIME Sniffing Standard defines it.
export function isBinaryByte(value: number): boolean {
  return (
    value <= 0x08 ||
    value === 0x0b ||
    (value >= 0x0e && value <= 0x1a) ||
    (value >= 0x1c && value <= 0x1f)
  );
}

function hasPdfHeader(sample: Uint8Array): boolean {
  // Readers accept a PDF header anywhere in the first kilobyte.
  const marker = ascii("%PDF-");
  for (let offset = 0; offset + marker.length <= sample.length; offset += 1) {
    if (startsWith(sample, marker, offset)) return true;
  }
  return false;
}

export function detectFormat(bytes: Uint8Array): Detection {
  const sample = bytes.subarray(0, SNIFF_LENGTH);

  if (hasPdfHeader(sample)) return { format: "pdf" };

  const known = UNSUPPORTED_SIGNATURES.find((signature) => signature.matches(sample));
  if (known) return { format: "unsupported", kind: known.kind };

  // A ZIP signature opens Word, PowerPoint, and plain archives alike, so the
  // member names decide. An unknown ZIP keeps the broad, honest label.
  if (startsWith(sample, [0x50, 0x4b, 0x03, 0x04])) {
    const office = detectOffice(bytes);
    if (office) return { format: office };
    return { format: "unsupported", kind: ZIP_KIND };
  }

  const body = startsWith(sample, UTF8_BOM) ? sample.subarray(UTF8_BOM.length) : sample;
  if (body.some(isBinaryByte)) return { format: "unsupported", kind: "binary file" };

  if (looksLikeHtml(body)) return { format: "html" };
  return { format: "text" };
}
