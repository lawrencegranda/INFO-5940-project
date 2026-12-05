import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { tempStore } from "./helpers.ts";

describe("course gate", () => {
  it("lists courses without a course and hides another course's file", () => {
    const { store, cleanup } = tempStore();
    try {
      const gate = createCourseGate(store);
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/9" },
        bytes: Buffer.from("syllabus deadline friday"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored) {
        throw new Error("expected the file to be stored");
      }
      store.recordExtraction(
        saved.versionId,
        { status: "success", text: "syllabus deadline friday", reason: null },
        "2026-12-05",
      );
      expect(gate.listCourses().map((course) => course.id)).toEqual([
        "info-5940",
      ]);
      expect(gate.readDocument("other-course", saved.documentId)).toEqual({
        found: false,
      });
      expect(gate.readHistory("other-course", saved.documentId)).toEqual({
        found: false,
      });
      expect(
        gate.readOriginal("other-course", saved.documentId, saved.versionId),
      ).toEqual({ found: false });
      expect(gate.search("other-course", "deadline")).toEqual([]);
      expect(gate.search("info-5940", "deadline")).toEqual([
        { documentId: saved.documentId, text: "syllabus deadline friday" },
      ]);
    } finally {
      cleanup();
    }
  });

  it("keeps an unfiled file out of course search", () => {
    const { store, cleanup } = tempStore();
    try {
      const gate = createCourseGate(store);
      const saved = store.save({
        place: {
          kind: "local",
          importIdentity: "import-1",
          displayName: "syllabus.pdf",
        },
        bytes: Buffer.from("unfiled notes"),
        course: null,
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored) {
        throw new Error("expected the file to be stored");
      }
      store.recordExtraction(
        saved.versionId,
        { status: "success", text: "unfiled notes", reason: null },
        "2026-12-05",
      );
      expect(gate.listInbox()).toHaveLength(1);
      expect(gate.search("info-5940", "unfiled")).toEqual([]);
    } finally {
      cleanup();
    }
  });
});
