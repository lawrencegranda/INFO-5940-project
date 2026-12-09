import { describe, expect, it } from "vitest";
import { readHtml } from "../../../src/library/extraction/html.ts";
import { MAX_PASSAGE_LENGTH, splitPassages } from "../../../src/library/extraction/passages.ts";
import { readText } from "../../../src/library/extraction/text.ts";

const joined = (passages: { text: string }[]) => passages.map((p) => p.text).join("");

function expectRangesPointIntoText(text: string, passages: ReturnType<typeof splitPassages>) {
  for (const passage of passages) {
    expect(passage.location.kind).toBe("range");
    if (passage.location.kind !== "range") continue;
    expect(text.slice(passage.location.start, passage.location.end)).toBe(passage.text);
  }
}

describe("passage splitting", () => {
  it("keeps a short read as one passage", () => {
    expect(splitPassages("Homework 3 is due Friday.")).toEqual([
      { text: "Homework 3 is due Friday.", location: { kind: "range", start: 0, end: 25 } },
    ]);
  });

  it("returns no passages for empty text", () => {
    expect(splitPassages("")).toEqual([]);
  });

  it("breaks at a paragraph once a passage is long enough", () => {
    const first = `${"Week 1 covers retrieval. ".repeat(10).trim()}\n\n`;
    const second = "Week 2 covers grounding.";
    const passages = splitPassages(first + second);
    expect(passages.map((p) => p.text)).toEqual([first, second]);
  });

  it("keeps a short heading with the paragraph after it", () => {
    const text = "Exam logistics\n\nThe final is in Gates G01 at 9 AM.";
    expect(splitPassages(text)).toHaveLength(1);
  });

  it("cuts a long line after a sentence, not inside a word", () => {
    const sentence = "Late work loses ten percent per day. ";
    const text = sentence.repeat(30);
    const passages = splitPassages(text);
    expect(passages.length).toBeGreaterThan(1);
    for (const passage of passages.slice(0, -1)) {
      expect(passage.text.length).toBeLessThanOrEqual(MAX_PASSAGE_LENGTH);
      expect(passage.text.endsWith(". ")).toBe(true);
    }
    expect(joined(passages)).toBe(text);
  });

  it("cuts a line with no spaces at the limit", () => {
    const text = "x".repeat(MAX_PASSAGE_LENGTH * 2 + 5);
    expect(splitPassages(text).map((p) => p.text.length)).toEqual([
      MAX_PASSAGE_LENGTH,
      MAX_PASSAGE_LENGTH,
      5,
    ]);
  });

  it("does not split an emoji's surrogate pair", () => {
    const text = `${"a".repeat(MAX_PASSAGE_LENGTH - 1)}📘${"b".repeat(10)}`;
    const passages = splitPassages(text);
    expect(passages[0].text.length).toBe(MAX_PASSAGE_LENGTH - 1);
    expect(passages[1].text.startsWith("📘")).toBe(true);
  });

  it("covers the text with no gap or overlap, and every range points back into it", () => {
    const text = [
      "INFO 5940 Syllabus",
      "",
      "Grading. ".repeat(80),
      "Office hours are on Tuesdays.",
      "",
      "Final exam: December 16.",
    ].join("\n");
    const passages = splitPassages(text);
    expect(joined(passages)).toBe(text);
    expectRangesPointIntoText(text, passages);
    passages.forEach((passage, index) => {
      if (index === 0 || passage.location.kind !== "range") return;
      const previous = passages[index - 1].location;
      expect(previous.kind === "range" && previous.end).toBe(passage.location.start);
    });
  });
});

describe("readers use the splitter", () => {
  it("splits a long text file into range passages", async () => {
    const text = "Assignment instructions. ".repeat(60);
    const result = await readText(new TextEncoder().encode(text));
    expect(result.passages.length).toBeGreaterThan(1);
    expect(joined(result.passages)).toBe(text);
    expectRangesPointIntoText(text, result.passages);
  });

  it("splits a long HTML page into range passages", async () => {
    const items = Array.from({ length: 40 }, (_, index) => `<li>Reading ${index + 1}: chapter notes</li>`);
    const result = await readHtml(new TextEncoder().encode(`<ul>${items.join("")}</ul>`));
    expect(result.passages.length).toBeGreaterThan(1);
    const text = joined(result.passages);
    expect(text.startsWith("Reading 1: chapter notes\nReading 2")).toBe(true);
    expectRangesPointIntoText(text, result.passages);
  });
});
