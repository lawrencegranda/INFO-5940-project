import type { ExtractionDraft, TextExtractor } from "../jobs.ts";
import { detectFormat } from "./detect.ts";
import { readHtml } from "./html.ts";
import { readDocx, readPptx, readXlsx } from "./ooxml.ts";
import { readPdf } from "./pdf.ts";
import { readText } from "./text.ts";
import type { Omission, ReadableFormat, Reader, ReaderResult } from "./types.ts";

const READERS: Record<ReadableFormat, Reader> = {
  pdf: readPdf,
  html: readHtml,
  text: readText,
  docx: readDocx,
  pptx: readPptx,
  xlsx: readXlsx,
};

const LISTED_EMBEDS = 3;

function listPages(pages: number[]): string {
  if (pages.length === 1) return `Page ${pages[0]} has`;
  const last = pages[pages.length - 1];
  return `Pages ${pages.slice(0, -1).join(", ")} and ${last} have`;
}

// Turns omissions into one plain sentence each, for the library screen
// (US-23, US-07). Omissions are reported, never filled in.
export function describeOmissions(omissions: Omission[]): string | null {
  const sentences: string[] = [];

  const pages = omissions.flatMap((o) => (o.kind === "page-without-text" ? [o.page] : []));
  if (pages.length > 0) {
    sentences.push(`${listPages(pages)} no text layer and ${pages.length === 1 ? "was" : "were"} not read.`);
  }

  const unreadable = omissions.reduce(
    (total, o) => total + (o.kind === "unreadable-bytes" ? o.count : 0),
    0,
  );
  if (unreadable > 0) {
    sentences.push(
      `${unreadable} ${unreadable === 1 ? "byte was" : "bytes were"} not valid UTF-8 and ${unreadable === 1 ? "is" : "are"} shown as �.`,
    );
  }

  const embeds = omissions.flatMap((o) => (o.kind === "embedded-file" ? [o.reference] : []));
  if (embeds.length > 0) {
    const listed = embeds.slice(0, LISTED_EMBEDS).join(", ");
    const more = embeds.length > LISTED_EMBEDS ? `, and ${embeds.length - LISTED_EMBEDS} more` : "";
    sentences.push(
      `${embeds.length} embedded ${embeds.length === 1 ? "file was" : "files were"} not read: ${listed}${more}.`,
    );
  }

  return sentences.length > 0 ? sentences.join(" ") : null;
}

function toDraft(result: ReaderResult): ExtractionDraft {
  const reason = [result.reason, describeOmissions(result.omissions)]
    .filter((part): part is string => part !== null && part !== "")
    .join(" ");
  return {
    status: result.status,
    // The searchable text is the passages joined in order, the same way the
    // store joins them. There is no second copy of the words.
    text: result.passages.map((passage) => passage.text).join(""),
    reason: reason === "" ? null : reason,
    passages: result.passages,
  };
}

// C-06 text extraction. Picks a reader from the leading bytes and returns the
// draft the job runner records (rules 15-18, 23, 24).
export const textExtractor: TextExtractor = {
  async read(bytes) {
    const detection = detectFormat(bytes);
    if (detection.format === "unsupported") {
      return toDraft({
        status: "unsupported",
        passages: [],
        omissions: [],
        reason: `This file type cannot be read yet: ${detection.kind}.`,
      });
    }
    return toDraft(await READERS[detection.format](bytes));
  },
};
