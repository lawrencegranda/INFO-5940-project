import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PassageDraft } from "../domain.ts";
import type { Omission, ReaderResult } from "./types.ts";

type TextItem = { str?: string; hasEOL?: boolean };

function pageText(items: TextItem[]): string {
  const raw = items.map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : "")).join("");
  return raw
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "";
}

function result(
  status: ReaderResult["status"],
  passages: PassageDraft[],
  omissions: Omission[],
  reason: string | null,
): ReaderResult {
  return { status, passages, omissions, reason };
}

// PDF reader. One passage per page that has text, located by page number.
// Each page passage ends with a line break, because the store joins passages
// with no separator. No OCR: a page without a text layer is an omission
// (rule 23), and a PDF with no text layer on any page is unsupported.
export async function readPdf(bytes: Uint8Array): Promise<ReaderResult> {
  // pdfjs may take ownership of the buffer it is given, so it gets a copy.
  const task = getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });

  try {
    let document;
    try {
      document = await task.promise;
    } catch (error) {
      if (errorName(error) === "PasswordException") {
        return result("unsupported", [], [], "The PDF is password-protected.");
      }
      return result("failed", [], [], `The PDF could not be opened: ${message(error)}`);
    }

    const total = document.numPages;
    if (total === 0) return result("failed", [], [], "The PDF has no pages.");

    const passages: PassageDraft[] = [];
    const omissions: Omission[] = [];

    for (let page = 1; page <= total; page += 1) {
      let text: string;
      try {
        const content = await (await document.getPage(page)).getTextContent();
        text = pageText(content.items as TextItem[]);
      } catch (error) {
        const reason = `Reading stopped at page ${page} of ${total}: ${message(error)}`;
        // A partial read keeps the pages read before it stopped. They are not
        // searchable (rule 18).
        return passages.length > 0
          ? result("partial", passages, omissions, reason)
          : result("failed", [], omissions, reason);
      }

      if (text === "") {
        omissions.push({ kind: "page-without-text", page });
      } else {
        passages.push({ text: `${text}\n`, location: { kind: "page", page } });
      }
    }

    if (passages.length === 0) {
      return result(
        "unsupported",
        [],
        omissions,
        "No page of this PDF has a text layer. Reading scanned pages needs OCR, which is not available yet.",
      );
    }
    return result("success", passages, omissions, null);
  } finally {
    await task.destroy();
  }
}
