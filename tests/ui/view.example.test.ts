import { describe, expect, it } from "vitest";
import {
  dayLabel,
  formatTags,
  inboxGroup,
  jobKindLabel,
  newCourseId,
  jobView,
  originalView,
  parseTags,
  savedDates,
} from "../../src/ui/view.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("job labels", () => {
  it("says a read file is ready to search, and keeps an omission note", () => {
    expect(jobView({ status: "succeeded", message: null })).toEqual({
      kindLabel: "Text",
      label: "Ready to search",
      tone: "done",
      reason: null,
      canRetry: false,
    });
    expect(
      jobView({ status: "succeeded", message: "Page 2 has no text layer and was not read." })
        .reason,
    ).toBe("Page 2 has no text layer and was not read.");
    expect(jobView({ kind: "summary", status: "succeeded", message: null }).label).toBe("Done");
  });

  it("says waiting for pending", () => {
    const view = jobView({ status: "pending", message: null });
    expect(view.label).toBe("Waiting");
    expect(view.tone).toBe("waiting");
    expect(view.canRetry).toBe(false);
  });

  it("shows the library's reason and Try again for failed and unsupported", () => {
    const failed = jobView({ status: "failed", message: "The PDF is damaged." });
    expect(failed).toMatchObject({
      label: "Couldn't read",
      tone: "problem",
      reason: "The PDF is damaged.",
      canRetry: true,
    });
    const unsupported = jobView({
      status: "unsupported",
      message: "This file type cannot be read yet: PNG image.",
    });
    expect(unsupported).toMatchObject({
      label: "No text found",
      tone: "problem",
      reason: "This file type cannot be read yet: PNG image.",
      canRetry: true,
    });
  });

  it("never hides a failure without a reason", () => {
    expect(jobView({ status: "failed", message: null }).reason).toBe("The file may be damaged.");
    expect(jobView({ status: "unsupported", message: "  " }).reason).toBe(
      "Images and scanned pages can't be read yet.",
    );
  });

  it("shows an unknown status as it is, not as done", () => {
    expect(jobView({ status: "running", message: null })).toMatchObject({
      label: "Unknown status: running",
      tone: "problem",
    });
  });

  it("names each job kind, and an unknown kind by its id", () => {
    expect(jobKindLabel("text-read")).toBe("Text");
    expect(jobKindLabel("word-search")).toBe("Word search");
    expect(jobKindLabel("summary")).toBe("Summary");
    expect(jobKindLabel("meaning-search")).toBe("Meaning search");
    expect(jobKindLabel(undefined)).toBe("Text");
    expect(jobKindLabel("course-facts")).toBe("course-facts");
    expect(jobKindLabel("toString")).toBe("toString");
  });
});

describe("date labels", () => {
  it("formats a stored day without shifting it by time zone", () => {
    expect(dayLabel("2026-12-08")).toBe("Dec 8, 2026");
    expect(dayLabel("2026-01-01T23:59:00Z")).toBe("Jan 1, 2026");
  });

  it("says unknown for a missing or impossible date", () => {
    expect(dayLabel(null)).toBe("Unknown");
    expect(dayLabel(undefined)).toBe("Unknown");
    expect(dayLabel("")).toBe("Unknown");
    expect(dayLabel("yesterday")).toBe("Unknown");
    expect(dayLabel("2026-02-30")).toBe("Unknown");
  });

  it("gives the saved date, and the saved-again date only when it is a later day", () => {
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: null })).toEqual([
      { label: "Saved", value: "Dec 1, 2026" },
    ]);
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: "2026-12-01" })).toEqual([
      { label: "Saved", value: "Dec 1, 2026" },
    ]);
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: "2026-12-05" })).toEqual([
      { label: "Saved", value: "Dec 1, 2026" },
      { label: "Saved again", value: "Dec 5, 2026" },
    ]);
    expect(savedDates({ firstSaved: null, lastConfirmed: null })).toEqual([
      { label: "Saved", value: "Unknown" },
    ]);
  });
});

describe("original kinds", () => {
  it("shows a PDF, HTML, and text, and downloads anything else", () => {
    expect(originalView(bytes("%PDF-1.7\n..."))).toEqual({ kind: "pdf" });
    expect(originalView(bytes("<!doctype html><title>Week 1</title>"))).toEqual({
      kind: "html",
    });
    expect(originalView(bytes("Office hours move to Thursday."))).toEqual({
      kind: "text",
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(originalView(png)).toEqual({
      kind: "download",
      reason: "This is a PNG image. Download it to open it.",
    });
  });

  it("treats an empty file as text, the way the library does", () => {
    expect(originalView(new Uint8Array())).toEqual({ kind: "text" });
  });
});

describe("tag text", () => {
  it("parses a typed line into clean, unique tags", () => {
    expect(parseTags(" exam ,  midterm  review,, exam ,")).toEqual([
      "exam",
      "midterm review",
    ]);
    expect(parseTags("")).toEqual([]);
  });

  it("formats tags as one line that parses back", () => {
    expect(formatTags(["exam", "midterm review"])).toBe("exam, midterm review");
    expect(parseTags(formatTags(["exam", "midterm review"]))).toEqual([
      "exam",
      "midterm review",
    ]);
  });
});

describe("inbox groups", () => {
  it("puts any failed or unreadable job first, then waiting, then ready", () => {
    expect(inboxGroup([{ status: "succeeded" }, { status: "unsupported" }])).toBe("attention");
    expect(inboxGroup([{ status: "failed" }, { status: "pending" }])).toBe("attention");
    expect(inboxGroup([{ status: "pending" }])).toBe("reading");
    expect(inboxGroup([{ status: "succeeded" }])).toBe("ready");
    expect(inboxGroup([])).toBe("ready");
  });
});

describe("new course ids", () => {
  it("makes a readable id from the name", () => {
    expect(newCourseId("INFO 5940: Applied ML", [])).toBe("info-5940-applied-ml");
    expect(newCourseId("数据科学 101", [])).toBe("数据科学-101");
  });

  it("never makes an empty, dot, or taken id", () => {
    expect(newCourseId("...", [])).toBe("course");
    expect(newCourseId("..", [])).toBe("course");
    expect(newCourseId("!!!", ["course"])).toBe("course-2");
    expect(newCourseId("CS 4780", ["cs-4780", "cs-4780-2"])).toBe("cs-4780-3");
  });
});
