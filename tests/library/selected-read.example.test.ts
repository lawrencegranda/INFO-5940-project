import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PassageDraft, TextReadStatus } from "../../src/library/domain.ts";
import {
  openStore,
  type LibraryStore,
  type PassageRef,
  type SelectedRead,
} from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

// Step 6 of the model and search plan: the stable-ID read projection that the
// word index and exact passage fetch build on.

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

const course = { id: "info-5940", title: "INFO 5940" };
const place = { kind: "web" as const, address: "https://canvas.example.edu/syllabus" };
// Reverse lexical order, so an ORDER BY id tie-break would pick the wrong read.
const readA = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const readB = "00000000-0000-4000-8000-000000000001";
const passagesA: PassageDraft[] = [
  { text: "The obsolete deadline is Friday.", location: { kind: "page", page: 1 } },
];
const passagesB: PassageDraft[] = [
  { text: "The revised deadline is Monday.", location: { kind: "page", page: 1 } },
  { text: "Submit through Canvas.", location: { kind: "page", page: 2 } },
];

function saveFile(store: LibraryStore, bytes = "syllabus v1", day = "2026-12-08") {
  const saved = store.save({
    place,
    bytes: Buffer.from(bytes),
    course,
    failureReason: null,
    day,
  });
  if (!saved.stored) throw new Error("Expected the original to be stored.");
  return saved;
}

function recordRead(
  store: LibraryStore,
  versionId: string,
  readId: ReturnType<typeof randomUUID>,
  status: TextReadStatus,
  passages: PassageDraft[],
  day = "2026-12-08",
) {
  vi.mocked(randomUUID).mockReturnValueOnce(readId);
  store.recordExtraction(
    versionId,
    {
      status,
      text: passages.map((passage) => passage.text).join(""),
      passages,
      reason: status === "success" ? null : `Synthetic ${status} read.`,
    },
    day,
  );
}

function refsOf(read: SelectedRead): PassageRef[] {
  return read.passages.map((passage) => ({
    documentId: read.documentId,
    versionId: read.versionId,
    textReadId: read.textReadId,
    passageId: passage.passageId,
  }));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("selected read with stable IDs", () => {
  it("selects same-day success B with its stored UUIDs, matching the existing reads", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = saveFile(store);
      recordRead(store, saved.versionId, readA, "success", passagesA);
      recordRead(store, saved.versionId, readB, "success", passagesB);

      const read = store.selectedRead(saved.documentId);
      expect(read).not.toBeNull();
      if (!read) return;
      expect(read.documentId).toBe(saved.documentId);
      expect(read.versionId).toBe(saved.versionId);
      expect(read.textReadId).toBe(readB);
      expect(read.passages.map((p) => p.position)).toEqual([0, 1]);
      expect(read.passages.map(({ text, location }) => ({ text, location }))).toEqual(
        passagesB,
      );
      for (const passage of read.passages) expect(passage.passageId).toMatch(UUID);
      expect(new Set(read.passages.map((p) => p.passageId)).size).toBe(2);

      // The same read the existing consumers already use.
      expect(store.listCitablePassages(saved.versionId)).toEqual(passagesB);
      expect(store.searchableText(saved.documentId)).toBe(
        read.passages.map((p) => p.text).join(""),
      );
    } finally {
      cleanup();
    }
  });

  it("keeps success B after later partial, failed and unsupported attempts", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = saveFile(store);
      recordRead(store, saved.versionId, readA, "success", passagesA);
      recordRead(store, saved.versionId, readB, "success", passagesB);
      const before = store.selectedRead(saved.documentId);
      const statuses = ["partial", "failed", "unsupported"] as const;
      for (const [index, status] of statuses.entries()) {
        recordRead(
          store,
          saved.versionId,
          `eeeeeeee-eeee-4eee-8eee-${String(index).padStart(12, "0")}`,
          status,
          [{ text: `Unusable ${status} text.`, location: { kind: "page", page: 9 } }],
          "2026-12-09",
        );
        expect(store.selectedRead(saved.documentId), status).toEqual(before);
      }
    } finally {
      cleanup();
    }
  });

  it("returns null without a usable read, and never falls back to an older version", () => {
    const { store, cleanup } = tempStore();
    try {
      expect(store.selectedRead("no-such-document")).toBeNull();

      const first = saveFile(store, "syllabus v1", "2026-12-08");
      expect(store.selectedRead(first.documentId)).toBeNull();
      recordRead(store, first.versionId, readA, "failed", passagesA);
      expect(store.selectedRead(first.documentId)).toBeNull();
      recordRead(store, first.versionId, readB, "success", passagesB);
      const old = store.selectedRead(first.documentId);
      expect(old?.versionId).toBe(first.versionId);

      const revised = saveFile(store, "syllabus v2", "2026-12-09");
      expect(revised.documentId).toBe(first.documentId);
      expect(revised.versionId).not.toBe(first.versionId);
      expect(store.selectedRead(first.documentId)).toBeNull();

      // The retained historical read is still fetchable by its exact reference.
      if (!old) return;
      for (const [index, ref] of refsOf(old).entries()) {
        expect(store.findPassage(ref)).toEqual(old.passages[index]);
      }
    } finally {
      cleanup();
    }
  });

  it("finds a passage only when the whole reference chain matches a successful read", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = saveFile(store);
      recordRead(store, saved.versionId, readA, "success", passagesA);
      recordRead(store, saved.versionId, readB, "success", passagesB);
      const other = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/other" },
        bytes: Buffer.from("another file"),
        course,
        failureReason: null,
        day: "2026-12-08",
      });
      if (!other.stored) throw new Error("Expected the second original to be stored.");
      recordRead(store, saved.versionId, "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "partial", [
        { text: "A partial read.", location: { kind: "page", page: 5 } },
      ]);

      const read = store.selectedRead(saved.documentId);
      if (!read) throw new Error("Expected a selected read.");
      const [ref] = refsOf(read);
      if (!ref) throw new Error("Expected a passage reference.");
      expect(store.findPassage(ref)).toEqual(read.passages[0]);

      // B's passage under another document, version or read, a missing
      // passage, and a non-successful read are all the same miss.
      for (const broken of [
        { ...ref, documentId: other.documentId },
        { ...ref, versionId: other.versionId },
        { ...ref, textReadId: readA },
        { ...ref, passageId: "missing-passage" },
        { ...ref, textReadId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" },
      ]) {
        expect(store.findPassage(broken)).toBeNull();
      }
    } finally {
      cleanup();
    }
  });

  it("keeps the same IDs after the library is closed and reopened", () => {
    const dir = mkdtempSync(join(tmpdir(), "course-copilot-"));
    try {
      const first = openStore(dir);
      const saved = saveFile(first);
      recordRead(first, saved.versionId, readA, "success", passagesA);
      recordRead(first, saved.versionId, readB, "success", passagesB);
      const before = first.selectedRead(saved.documentId);
      first.close();

      const reopened = openStore(dir);
      try {
        expect(reopened.selectedRead(saved.documentId)).toEqual(before);
        if (before) {
          for (const [index, ref] of refsOf(before).entries()) {
            expect(reopened.findPassage(ref)).toEqual(before.passages[index]);
          }
        }
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
