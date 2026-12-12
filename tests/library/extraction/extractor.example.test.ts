import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../../src/library/course-gate.ts";
import { describeOmissions, textExtractor } from "../../../src/library/extraction/extractor.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import { tempStore } from "../helpers.ts";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const course = { id: "info-5940", title: "INFO 5940" };

describe("text extractor", () => {
  it("reads a PDF into page passages and joins them as the text", async () => {
    const draft = await textExtractor.read(fixture("syllabus.pdf"));
    expect(draft.status).toBe("success");
    expect(draft.reason).toBeNull();
    expect(draft.passages?.map((p) => p.location)).toEqual([
      { kind: "page", page: 1 },
      { kind: "page", page: 2 },
    ]);
    expect(draft.text).toBe(draft.passages?.map((p) => p.text).join(""));
  });

  it("names pages without text in the reason of a successful read", async () => {
    const draft = await textExtractor.read(fixture("figure-page.pdf"));
    expect(draft.status).toBe("success");
    expect(draft.reason).toBe("Page 2 has no text layer and was not read.");
  });

  it("routes HTML and plain text by their bytes", async () => {
    const html = await textExtractor.read(fixture("announcement.html"));
    expect(html.status).toBe("success");
    expect(html.text).toContain("The midterm moves to Thursday, December 10.");
    expect(html.reason).toBe(
      "2 embedded files were not read: https://canvas.example.edu/files/42/preview, diagram.png.",
    );

    const text = await textExtractor.read(fixture("syllabus.txt"));
    expect(text.status).toBe("success");
    expect(text.text).toContain("The final exam is in Gates G01.");
  });

  it("returns unsupported with a plain reason for an image", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(await textExtractor.read(png)).toEqual({
      status: "unsupported",
      text: "",
      reason: "This file type cannot be read yet: PNG image.",
      passages: [],
    });
  });

  it("keeps the pages before a stop on a partial read", async () => {
    const draft = await textExtractor.read(fixture("stops-partway.pdf"));
    expect(draft.status).toBe("partial");
    expect(draft.passages).toHaveLength(2);
    expect(draft.reason).toMatch(/^Reading stopped at page 3 of 3: /);
  });
});

describe("omission reasons", () => {
  it("lists several pages in one sentence", () => {
    expect(
      describeOmissions([
        { kind: "page-without-text", page: 2 },
        { kind: "page-without-text", page: 4 },
        { kind: "page-without-text", page: 7 },
      ]),
    ).toBe("Pages 2, 4 and 7 have no text layer and were not read.");
  });

  it("shortens a long list of embedded files", () => {
    const embeds = ["a.png", "b.png", "c.png", "d.png", "e.png"].map((reference) => ({
      kind: "embedded-file" as const,
      reference,
    }));
    expect(describeOmissions(embeds)).toBe(
      "5 embedded files were not read: a.png, b.png, c.png, and 2 more.",
    );
  });

  it("reports unreadable bytes", () => {
    expect(describeOmissions([{ kind: "unreadable-bytes", count: 1 }])).toBe(
      "1 byte was not valid UTF-8 and is shown as �.",
    );
  });

  it("gives no reason when nothing was left out", () => {
    expect(describeOmissions([])).toBeNull();
  });
});

describe("extraction in the library (Gate 1)", () => {
  it("ends a saved PDF with a succeeded job, stored page passages, and search", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.pdf" },
        bytes: Buffer.from(fixture("syllabus.pdf")),
        course,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");

      await createJobRunner(store, textExtractor).schedule(saved.jobId);

      expect(store.getJob(saved.jobId)?.status).toBe("succeeded");
      expect(store.listPassages(saved.versionId)).toEqual([
        {
          text: "INFO 5940 Syllabus\nHomework 3 is due Friday, December 11.\n",
          location: { kind: "page", page: 1 },
        },
        { text: "The final exam is in Gates G01.\n", location: { kind: "page", page: 2 } },
      ]);
      expect(createCourseGate(store).search("info-5940", "Gates")).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("marks a saved image unsupported after its tries and stores no passages", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/photo.png" },
        bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        course,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");

      await createJobRunner(store, textExtractor).schedule(saved.jobId);

      expect(store.getJob(saved.jobId)).toMatchObject({
        status: "unsupported",
        message: "This file type cannot be read yet: PNG image.",
      });
      expect(store.listPassages(saved.versionId)).toEqual([]);
    } finally {
      cleanup();
    }
  });
});
