import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { PassageDraft, TextReadStatus } from "../../src/library/domain.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

const course = { id: "info-5940", title: "INFO 5940" };
const original = Buffer.from("the original syllabus bytes");
const oldReadId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const newReadId = "00000000-0000-4000-8000-000000000001";
const oldText = "The obsolete deadline is Friday.";
const newText = "The revised deadline is Monday.";
const newPassage: PassageDraft = {
  text: newText,
  location: { kind: "page", page: 3 },
};

function saveCourseFile(store: LibraryStore) {
  const saved = store.save({
    place: { kind: "web", address: "https://canvas.example.edu/syllabus" },
    bytes: original,
    course,
    failureReason: null,
    day: "2026-12-08",
  });
  if (!saved.stored) throw new Error("Expected the original to be stored.");
  return saved;
}

function recordRead(
  store: LibraryStore,
  versionId: string,
  readId: ReturnType<typeof randomUUID>,
  status: TextReadStatus,
  passage: PassageDraft,
  day = "2026-12-08",
) {
  // Only the read's ID is controlled. Passage IDs and all save IDs still use
  // real UUIDs. Reverse lexical read IDs make the old ORDER BY id fail reliably.
  vi.mocked(randomUUID).mockReturnValueOnce(readId);
  store.recordExtraction(
    versionId,
    {
      status,
      text: passage.text,
      passages: [passage],
      reason: status === "success" ? null : `Synthetic ${status} read.`,
    },
    day,
  );
}

function recordSameDaySuccesses(store: LibraryStore, versionId: string) {
  recordRead(store, versionId, oldReadId, "success", {
    text: oldText,
    location: { kind: "page", page: 1 },
  });
  recordRead(store, versionId, newReadId, "success", newPassage);
}

describe("latest successful stored read", () => {
  it("uses insertion order for same-day successes across search and citable passages", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = saveCourseFile(store);
      recordSameDaySuccesses(store, saved.versionId);
      const gate = createCourseGate(store);

      expect(store.listCitablePassages(saved.versionId)).toEqual([newPassage]);
      expect.soft(store.searchableText(saved.documentId)).toBe(newText);
      expect.soft(gate.search(course.id, "Monday")).toEqual([
        { documentId: saved.documentId, text: newText },
      ]);
      expect.soft(gate.search(course.id, "Friday")).toEqual([]);
      expect(gate.search("other-course", "Monday")).toEqual([]);
      expect(gate.readOriginal(course.id, saved.documentId, saved.versionId)).toEqual({
        found: true,
        value: original,
      });
    } finally {
      cleanup();
    }
  });

  it("keeps success B after later partial, failed and unsupported attempts", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = saveCourseFile(store);
      recordSameDaySuccesses(store, saved.versionId);
      const statuses = ["partial", "failed", "unsupported"] as const;
      for (const [index, status] of statuses.entries()) {
        const readId: ReturnType<typeof randomUUID> =
          `eeeeeeee-eeee-4eee-8eee-${String(index).padStart(12, "0")}`;
        recordRead(
          store,
          saved.versionId,
          readId,
          status,
          { text: `Unusable ${status} replacement.`, location: { kind: "page", page: 9 } },
          "2026-12-09",
        );
        expect(store.listCitablePassages(saved.versionId)).toEqual([newPassage]);
        expect.soft(store.searchableText(saved.documentId), status).toBe(newText);
        expect.soft(store.searchStoredText(course.id, "Monday"), status).toEqual([
          { documentId: saved.documentId, text: newText },
        ]);
        expect(store.searchStoredText(course.id, "Unusable")).toEqual([]);
      }
      expect(Buffer.from(store.openBytes(saved.versionId) ?? [])).toEqual(original);
    } finally {
      cleanup();
    }
  });

  it("keeps the extraction day ahead of insertion order when selecting success", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = saveCourseFile(store);
      recordRead(store, saved.versionId, oldReadId, "success", {
        text: oldText,
        location: { kind: "page", page: 1 },
      });
      recordRead(store, saved.versionId, newReadId, "success", newPassage, "2026-12-09");
      // A historical-day import appended later must not outrank the next day.
      recordRead(
        store,
        saved.versionId,
        "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        "success",
        { text: "An earlier-day read appended last.", location: { kind: "page", page: 2 } },
      );

      expect(store.searchableText(saved.documentId)).toBe(newText);
      expect(store.listCitablePassages(saved.versionId)).toEqual([newPassage]);
      expect(createCourseGate(store).search(course.id, "Monday")).toEqual([
        { documentId: saved.documentId, text: newText },
      ]);
    } finally {
      cleanup();
    }
  });
});
