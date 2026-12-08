import { describe, expect, it } from "vitest";
import type { Course, PassageDraft } from "../../../src/library/domain.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import {
  FILING_SCHEMA,
  suggestFiling,
  type FilingInput,
} from "../../../src/library/knowledge/filing.ts";
import { SECTION_CHARACTERS } from "../../../src/library/knowledge/summaries.ts";
import { tempStore } from "../helpers.ts";

const courses: Course[] = [
  { id: "info-5940", title: "INFO 5940" },
  { id: "cs-5110", title: "CS 5110" },
];

function passages(...texts: string[]): PassageDraft[] {
  let start = 0;
  return texts.map((text) => {
    const passage: PassageDraft = { text, location: { kind: "range", start, end: start + text.length } };
    start += text.length;
    return passage;
  });
}

function input(...texts: string[]): FilingInput {
  return { itemId: "doc-1", passages: passages(...texts), courses };
}

const syllabus = ["INFO 5940 Syllabus\n\n", "Assignment 2 is due November 20, 2026.\n"];

describe("filing suggestions", () => {
  it("suggests an existing course in the unfiled scope, citing its passages", async () => {
    const gateway = fakeGateway.ok({ courseId: "info-5940", passageIds: ["0"] });
    const result = await suggestFiling(input(...syllabus), gateway);

    expect(gateway.calls).toHaveLength(1);
    expect(gateway.calls[0]).toMatchObject({
      scope: { kind: "unfiled", itemId: "doc-1" },
      passages: [{ passageId: "0" }, { passageId: "1" }],
      schema: FILING_SCHEMA,
    });
    expect(gateway.calls[0].prompt).toContain("- info-5940: INFO 5940");
    expect(gateway.calls[0].prompt).toContain("- cs-5110: CS 5110");
    expect(result).toEqual({
      status: "suggested",
      suggestion: { courseId: "info-5940", title: "INFO 5940", passages: [0], model: "fake-model" },
    });
  });

  it("rejects a course the student does not have, even one named in the file", async () => {
    const gateway = fakeGateway.ok({ courseId: "INFO 6000", passageIds: ["0"] });
    const result = await suggestFiling(input("INFO 6000 Syllabus\n"), gateway);

    expect(result).toEqual({
      status: "rejected",
      error: 'The model\'s filing suggestion could not be used: "INFO 6000" is not one of your courses.',
    });
  });

  it("leaves manual filing when the model is unavailable", async () => {
    expect(await suggestFiling(input(...syllabus), fakeGateway.unavailable())).toEqual({
      status: "no-model",
    });
  });

  it("shows an error and leaves manual filing on invalid output", async () => {
    const result = await suggestFiling(input(...syllabus), fakeGateway.invalidOutput("bad json"));
    expect(result).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: bad json.",
    });
  });

  it("reports no match when the model finds no course that fits", async () => {
    const result = await suggestFiling(input(...syllabus), fakeGateway.ok({ courseId: " ", passageIds: [] }));
    expect(result).toEqual({ status: "no-match" });
  });

  it("rejects a suggestion with no evidence or a passage it was not sent", async () => {
    expect(
      await suggestFiling(input(...syllabus), fakeGateway.ok({ courseId: "info-5940", passageIds: [] })),
    ).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: it does not name the passages it used.",
    });
    expect(
      await suggestFiling(input(...syllabus), fakeGateway.ok({ courseId: "info-5940", passageIds: ["7"] })),
    ).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: it cites passage 7, which was not sent.",
    });
    expect(await suggestFiling(input(...syllabus), fakeGateway.ok({ course: "info-5940" }))).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: the answer has no course id or passage list.",
    });
  });

  it("does not call the model when there are no courses or no text", async () => {
    const gateway = fakeGateway.ok({ courseId: "info-5940", passageIds: ["0"] });
    expect(await suggestFiling({ ...input(...syllabus), courses: [] }, gateway)).toEqual({
      status: "nothing-to-suggest",
      reason: "There are no courses to suggest yet.",
    });
    expect(await suggestFiling(input(), gateway)).toEqual({
      status: "nothing-to-suggest",
      reason: "There is no stored text to read.",
    });
    expect(gateway.calls).toHaveLength(0);
  });

  it("sends only the first section of a long file", async () => {
    const long = Array.from({ length: 3 }, (_, i) => `${i}`.repeat(SECTION_CHARACTERS - 10));
    const gateway = fakeGateway.ok({ courseId: "cs-5110", passageIds: ["0"] });
    await suggestFiling(input(...long), gateway);

    expect(gateway.calls[0].passages.map((passage) => passage.passageId)).toEqual(["0"]);
  });

  it("never files the item or creates a course", async () => {
    const { store, cleanup } = tempStore();
    try {
      store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/other.txt" },
        bytes: Buffer.from("CS 5110 notes\n"),
        course: courses[1],
        failureReason: null,
        day: "2026-12-08",
      });
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus.join("")),
        course: null,
        failureReason: null,
        day: "2026-12-08",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
      await createJobRunner(store, textExtractor).schedule(saved.jobId);
      const before = store.listCourses();

      const result = await suggestFiling(
        { itemId: saved.documentId, passages: store.listCitablePassages(saved.versionId), courses: before },
        fakeGateway.ok({ courseId: "cs-5110", passageIds: ["0"] }),
      );

      expect(result.status).toBe("suggested");
      expect(store.getDocument(saved.documentId)?.courseId).toBeNull();
      expect(store.listInbox().map((document) => document.id)).toContain(saved.documentId);
      expect(store.listCourses()).toEqual(before);
    } finally {
      cleanup();
    }
  });
});
