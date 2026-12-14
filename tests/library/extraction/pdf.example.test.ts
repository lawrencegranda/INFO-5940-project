import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readPdf } from "../../../src/library/extraction/pdf.ts";

// The fixtures are written by fixtures/make-pdf-fixtures.mjs.
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

describe("PDF reader", () => {
  it("reads a text PDF as one passage per page", async () => {
    const result = await readPdf(fixture("syllabus.pdf"));
    expect(result).toEqual({
      status: "success",
      passages: [
        {
          text: "INFO 5940 Syllabus\nHomework 3 is due Friday, December 11.\n",
          location: { kind: "page", page: 1 },
        },
        { text: "The final exam is in Gates G01.\n", location: { kind: "page", page: 2 } },
      ],
      omissions: [],
      reason: null,
    });
  });

  it("keeps a PDF with one figure-only page a success and names that page", async () => {
    const result = await readPdf(fixture("figure-page.pdf"));
    expect(result.status).toBe("success");
    expect(result.omissions).toEqual([{ kind: "page-without-text", page: 2 }]);
    expect(result.passages.map((passage) => passage.location)).toEqual([
      { kind: "page", page: 1 },
      { kind: "page", page: 3 },
    ]);
    expect(result.passages[1].text).toBe("Quiz 2 covers weeks 4 and 5.\n");
  });

  it("marks a PDF that stops partway as partial and keeps the pages before", async () => {
    const result = await readPdf(fixture("stops-partway.pdf"));
    expect(result.status).toBe("partial");
    expect(result.passages.map((passage) => passage.location)).toEqual([
      { kind: "page", page: 1 },
      { kind: "page", page: 2 },
    ]);
    expect(result.reason).toMatch(/^Reading stopped at page 3 of 3: /);
  });

  it("calls a PDF with no text layer on any page unsupported", async () => {
    const result = await readPdf(fixture("scanned.pdf"));
    expect(result).toEqual({
      status: "unsupported",
      passages: [],
      omissions: [
        { kind: "page-without-text", page: 1 },
        { kind: "page-without-text", page: 2 },
      ],
      reason:
        "No page of this PDF has a text layer. Reading scanned pages needs OCR, which is not available yet.",
    });
  });

  it("fails a damaged file", async () => {
    const result = await readPdf(fixture("damaged.pdf"));
    expect(result.status).toBe("failed");
    expect(result.passages).toEqual([]);
    expect(result.reason).toMatch(/^The PDF could not be opened: /);
  });

  it("leaves the caller's bytes untouched", async () => {
    const bytes = fixture("syllabus.pdf");
    const copy = bytes.slice();
    await readPdf(bytes);
    expect(bytes).toEqual(copy);
  });

  it("gives the same result for the same bytes", async () => {
    const bytes = fixture("figure-page.pdf");
    expect(await readPdf(bytes)).toEqual(await readPdf(bytes));
  });
});
