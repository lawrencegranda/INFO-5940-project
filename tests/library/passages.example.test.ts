import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { tempStore } from "./helpers.ts";

describe("passages", () => {
  it("keeps a text page searchable when another page has no text", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/pdf" },
        bytes: Buffer.from("pdf-bytes"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-06",
      });
      if (!saved.stored) {
        throw new Error("expected a stored file");
      }
      store.recordExtraction(
        saved.versionId,
        {
          status: "success",
          text: "",
          reason: "Page 2 has no text.",
          passages: [
            {
              text: "The draft is due Friday.",
              location: { kind: "page", page: 1 },
            },
            {
              text: "Bring a printed copy.",
              location: { kind: "page", page: 3 },
            },
          ],
        },
        "2026-12-06",
      );
      const passages = store.listPassages(saved.versionId);
      expect(passages.map((passage) => passage.text).join("")).toBe(
        "The draft is due Friday.Bring a printed copy.",
      );
      expect(passages).toEqual([
        {
          text: "The draft is due Friday.",
          location: { kind: "page", page: 1 },
        },
        { text: "Bring a printed copy.", location: { kind: "page", page: 3 } },
      ]);
      expect(createCourseGate(store).search("info-5940", "Friday")).toEqual([
        {
          documentId: saved.documentId,
          text: "The draft is due Friday.Bring a printed copy.",
        },
      ]);
      expect(Buffer.from(store.openBytes(saved.versionId) ?? [])).toEqual(
        Buffer.from("pdf-bytes"),
      );
    } finally {
      cleanup();
    }
  });

  it("stores no passages for a failed read", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/bad" },
        bytes: Buffer.from("original"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-06",
      });
      if (!saved.stored) {
        throw new Error("expected a stored file");
      }
      store.recordExtraction(
        saved.versionId,
        {
          status: "failed",
          text: "should not be stored",
          reason: "The reader stopped.",
          passages: [{ text: "nope", location: { kind: "page", page: 1 } }],
        },
        "2026-12-06",
      );
      expect(store.listPassages(saved.versionId)).toEqual([]);
      expect(store.searchableText(saved.documentId)).toBeNull();
    } finally {
      cleanup();
    }
  });
});
