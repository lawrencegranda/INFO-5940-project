import { isBinaryByte } from "./detect.ts";
import type { ReaderResult } from "./types.ts";

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const REPLACEMENT = "�";

export type DecodedText = {
  text: string;
  // Bytes that were not valid UTF-8. Each one appears in the text as U+FFFD.
  unreadable: number;
};

function hasBom(bytes: Uint8Array): boolean {
  return UTF8_BOM.every((value, index) => bytes[index] === value);
}

// A U+FFFD that the source itself spelled out as EF BF BD is real text,
// not an unreadable byte.
function countEncodedReplacements(bytes: Uint8Array): number {
  let count = 0;
  for (let index = 0; index + 2 < bytes.length; index += 1) {
    if (bytes[index] === 0xef && bytes[index + 1] === 0xbf && bytes[index + 2] === 0xbd) {
      count += 1;
      index += 2;
    }
  }
  return count;
}

// Decodes UTF-8 without throwing, and counts the bytes it could not read.
// Line endings become "\n" so character ranges are stable.
export function decodeUtf8(bytes: Uint8Array): DecodedText {
  const body = hasBom(bytes) ? bytes.subarray(UTF8_BOM.length) : bytes;
  const decoded = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true }).decode(body);
  const replacements = decoded.split(REPLACEMENT).length - 1;
  const unreadable = Math.max(0, replacements - countEncodedReplacements(body));
  return { text: decoded.replace(/\r\n?/g, "\n"), unreadable };
}

function failed(reason: string): ReaderResult {
  return { status: "failed", passages: [], omissions: [], reason };
}

// Plain-text reader. The whole read is one range passage here; Step 4 splits
// text into smaller passages.
export async function readText(bytes: Uint8Array): Promise<ReaderResult> {
  if (bytes.some(isBinaryByte)) {
    return {
      status: "unsupported",
      passages: [],
      omissions: [],
      reason: "The file contains binary data, not text.",
    };
  }

  const { text, unreadable } = decodeUtf8(bytes);
  if (text.trim() === "") return failed("The file has no text.");
  if (unreadable > 0 && text.split(REPLACEMENT).join("").trim() === "") {
    return failed("The file is not readable UTF-8 text.");
  }

  return {
    status: "success",
    passages: [{ text, location: { kind: "range", start: 0, end: text.length } }],
    omissions: unreadable > 0 ? [{ kind: "unreadable-bytes", count: unreadable }] : [],
    reason: null,
  };
}
