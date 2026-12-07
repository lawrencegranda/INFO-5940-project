import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { detectFormat } from "../../../src/library/extraction/detect.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { readHtml } from "../../../src/library/extraction/html.ts";
import { splitPassages } from "../../../src/library/extraction/passages.ts";
import { readPdf } from "../../../src/library/extraction/pdf.ts";
import { decodeUtf8, readText } from "../../../src/library/extraction/text.ts";
import type { Reader, ReaderResult } from "../../../src/library/extraction/types.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261207);
console.log(`fast-check seed ${seed}`);

const STATUSES = ["success", "failed", "partial", "unsupported"];
const encode = (text: string) => new TextEncoder().encode(text);
const joined = (result: ReaderResult) => result.passages.map((passage) => passage.text).join("");

// Text with paragraphs, long lines, and characters outside the Basic
// Multilingual Plane, so cuts land in awkward places.
const courseText = fc
  .array(
    fc.oneof(
      fc.string({ unit: "grapheme", maxLength: 900 }),
      fc.constantFrom("", "\n", "Exam on December 16. ", "📘 notes", "x".repeat(700)),
    ),
    { maxLength: 12 },
  )
  .map((parts) => parts.join("\n"));

const anyBytes = fc.uint8Array({ maxLength: 2048 });
const pdfLikeBytes = anyBytes.map((tail) => new Uint8Array([...encode("%PDF-1.4\n"), ...tail]));
const htmlLikeBytes = fc
  .tuple(fc.constantFrom("<html>", "<p>", "<div>", "<!doctype html>"), fc.string({ maxLength: 500 }))
  .map(([opening, body]) => encode(`${opening}${body}`));

function expectWellFormed(result: ReaderResult) {
  expect(STATUSES).toContain(result.status);
  if (result.status === "failed" || result.status === "unsupported") {
    expect(result.passages).toEqual([]);
  }
  if (result.status === "success") expect(result.passages.length).toBeGreaterThan(0);
}

function expectRangesInsideRead(result: ReaderResult) {
  const text = joined(result);
  for (const passage of result.passages) {
    if (passage.location.kind !== "range") continue;
    const { start, end } = passage.location;
    expect(0 <= start && start < end && end <= text.length).toBe(true);
    expect(text.slice(start, end)).toBe(passage.text);
  }
}

describe("extraction properties", () => {
  it("joins split passages back into the text", () => {
    fc.assert(
      fc.property(courseText, (text) => {
        expect(splitPassages(text).map((passage) => passage.text).join("")).toBe(text);
      }),
      { seed, numRuns: 200 },
    );
  });

  it("keeps every range inside the read and contiguous", () => {
    fc.assert(
      fc.property(courseText, (text) => {
        let next = 0;
        for (const passage of splitPassages(text)) {
          if (passage.location.kind !== "range") throw new Error("expected a range");
          expect(passage.location.start).toBe(next);
          expect(passage.location.end).toBeLessThanOrEqual(text.length);
          expect(text.slice(passage.location.start, passage.location.end)).toBe(passage.text);
          next = passage.location.end;
        }
        expect(next).toBe(text.length);
      }),
      { seed, numRuns: 200 },
    );
  });

  it("returns the decoded text as the text reader's passages", async () => {
    await fc.assert(
      fc.asyncProperty(courseText, async (text) => {
        const bytes = encode(text);
        const result = await readText(bytes);
        expectWellFormed(result);
        if (result.status === "success") {
          expect(joined(result)).toBe(decodeUtf8(bytes).text);
          expectRangesInsideRead(result);
        }
      }),
      { seed, numRuns: 100 },
    );
  });

  it("detects one of the four formats for any bytes", () => {
    fc.assert(
      fc.property(anyBytes, (bytes) => {
        expect(["pdf", "html", "text", "unsupported"]).toContain(detectFormat(bytes).format);
      }),
      { seed, numRuns: 300 },
    );
  });

  it("returns the extractor's text as its passages joined in order", async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(anyBytes, htmlLikeBytes, courseText.map(encode)), async (bytes) => {
        const draft = await textExtractor.read(bytes);
        expect(STATUSES).toContain(draft.status);
        expect(draft.text).toBe((draft.passages ?? []).map((passage) => passage.text).join(""));
      }),
      { seed, numRuns: 150 },
    );
  });

  const readers: Array<[string, Reader, fc.Arbitrary<Uint8Array>, number]> = [
    ["text", readText, anyBytes, 200],
    ["HTML", readHtml, fc.oneof(anyBytes, htmlLikeBytes), 200],
    ["PDF", readPdf, fc.oneof(anyBytes, pdfLikeBytes), 50],
  ];

  for (const [name, read, bytes, numRuns] of readers) {
    it(`never throws in the ${name} reader and returns one of the four statuses`, async () => {
      await fc.assert(
        fc.asyncProperty(bytes, async (input) => {
          const result = await read(input);
          expectWellFormed(result);
          expectRangesInsideRead(result);
        }),
        { seed, numRuns },
      );
    });

    it(`gives the same result twice for the same bytes in the ${name} reader`, async () => {
      await fc.assert(
        fc.asyncProperty(bytes, async (input) => {
          expect(await read(input)).toEqual(await read(input));
        }),
        { seed, numRuns: Math.ceil(numRuns / 2) },
      );
    });
  }
});
