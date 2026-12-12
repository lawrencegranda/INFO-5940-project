import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import type { PassageDraft, TextReadStatus } from "../../src/library/domain.ts";
import { WORD_INDEX_TABLE } from "../../src/library/index/word-index.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";

// Step 7 of the model and search plan: the persistent FTS5 word index.
// Tests open the temporary library file read-only to inspect what was indexed.

const course = { id: "info-5940", title: "INFO 5940" };
const syllabus = { kind: "web" as const, address: "https://canvas.example.edu/syllabus" };
const schedule = { kind: "web" as const, address: "https://canvas.example.edu/schedule" };

type IndexRow = {
  body: string;
  documentId: string;
  versionId: string;
  textReadId: string;
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function libraryDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "course-copilot-"));
  dirs.push(dir);
  return dir;
}

function indexRows(dir: string): IndexRow[] {
  const reader = new DatabaseSync(join(dir, "library.sqlite"), { readOnly: true });
  try {
    return reader
      .prepare(
        `SELECT body, document_id AS documentId, version_id AS versionId,
                text_read_id AS textReadId
         FROM ${WORD_INDEX_TABLE} ORDER BY document_id`,
      )
      .all() as IndexRow[];
  } finally {
    reader.close();
  }
}

function matching(dir: string, word: string): string[] {
  const reader = new DatabaseSync(join(dir, "library.sqlite"), { readOnly: true });
  try {
    const rows = reader
      .prepare(
        `SELECT document_id AS documentId FROM ${WORD_INDEX_TABLE}
         WHERE ${WORD_INDEX_TABLE} MATCH ? ORDER BY document_id`,
      )
      .all(`"${word}"`) as Array<{ documentId: string }>;
    return rows.map((row) => row.documentId);
  } finally {
    reader.close();
  }
}

function save(store: LibraryStore, place = syllabus, bytes = "syllabus v1", day = "2026-12-08") {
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

function read(
  store: LibraryStore,
  versionId: string,
  status: TextReadStatus,
  passages: PassageDraft[],
  day = "2026-12-08",
) {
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

const page = (text: string, n: number): PassageDraft => ({
  text,
  location: { kind: "page", page: n },
});

describe("word index", () => {
  it("indexes the selected read with its stable IDs, passages kept apart", () => {
    const dir = libraryDir();
    const store = openStore(dir);
    try {
      const saved = save(store);
      read(store, saved.versionId, "success", [page("Old deadline is Friday.", 1)]);
      read(store, saved.versionId, "success", [
        page("Project report", 1),
        page("due Monday.", 2),
      ]);
      const selected = store.selectedRead(saved.documentId);
      if (!selected) throw new Error("Expected a selected read.");

      expect(store.refreshWordIndex(saved.documentId)).toEqual({
        status: "indexed",
        textReadId: selected.textReadId,
      });
      expect(indexRows(dir)).toEqual([
        {
          body: "Project report\ndue Monday.",
          documentId: saved.documentId,
          versionId: saved.versionId,
          textReadId: selected.textReadId,
        },
      ]);
      expect(matching(dir, "monday")).toEqual([saved.documentId]);
      // The separator keeps "report" and "due" as two words.
      expect(matching(dir, "reportdue")).toEqual([]);
      // Words only in the older successful read are not indexed.
      expect(matching(dir, "friday")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("is idempotent and replaces an obsolete entry after a newer successful read", () => {
    const dir = libraryDir();
    const store = openStore(dir);
    try {
      const saved = save(store);
      read(store, saved.versionId, "success", [page("Quiz on Tuesday.", 1)]);
      store.refreshWordIndex(saved.documentId);
      store.refreshWordIndex(saved.documentId);
      expect(indexRows(dir)).toHaveLength(1);

      read(store, saved.versionId, "failed", [], "2026-12-09");
      store.refreshWordIndex(saved.documentId);
      expect(matching(dir, "tuesday")).toEqual([saved.documentId]);

      read(store, saved.versionId, "success", [page("Quiz moved to Thursday.", 1)], "2026-12-10");
      store.refreshWordIndex(saved.documentId);
      expect(indexRows(dir)).toHaveLength(1);
      expect(matching(dir, "thursday")).toEqual([saved.documentId]);
      expect(matching(dir, "tuesday")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("removes the entry when the current version has no successful read yet", () => {
    const dir = libraryDir();
    const store = openStore(dir);
    try {
      const first = save(store, syllabus, "syllabus v1", "2026-12-08");
      read(store, first.versionId, "success", [page("Office hours Wednesday.", 1)]);
      store.refreshWordIndex(first.documentId);
      expect(matching(dir, "wednesday")).toEqual([first.documentId]);

      const revised = save(store, syllabus, "syllabus v2", "2026-12-09");
      expect(revised.documentId).toBe(first.documentId);
      expect(store.refreshWordIndex(first.documentId)).toEqual({ status: "empty" });
      expect(indexRows(dir)).toEqual([]);

      read(store, revised.versionId, "success", [page("Office hours Thursday.", 1)], "2026-12-09");
      store.refreshWordIndex(first.documentId);
      expect(indexRows(dir).map((row) => row.versionId)).toEqual([revised.versionId]);
    } finally {
      store.close();
    }
  });

  it("indexes nothing for failed, unsupported or empty successful reads", () => {
    const dir = libraryDir();
    const store = openStore(dir);
    try {
      const failed = save(store, syllabus, "a");
      read(store, failed.versionId, "failed", []);
      const unsupported = save(store, schedule, "b");
      read(store, unsupported.versionId, "unsupported", []);
      const blank = save(store, { kind: "web", address: "https://canvas.example.edu/blank" }, "c");
      read(store, blank.versionId, "success", [page("   ", 1)]);

      for (const document of [failed, unsupported, blank]) {
        expect(store.refreshWordIndex(document.documentId)).toEqual({ status: "empty" });
      }
      expect(store.refreshWordIndex("no-such-document")).toEqual({ status: "empty" });
      expect(indexRows(dir)).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("keeps entries across reopen, and a rebuild after reopen gives the same index", () => {
    const dir = libraryDir();
    const first = openStore(dir);
    const a = save(first, syllabus, "syllabus");
    read(first, a.versionId, "success", [page("Exam in Statler Hall.", 1)]);
    const b = save(first, schedule, "schedule");
    read(first, b.versionId, "success", [page("Exam review session.", 1)]);
    const c = save(first, { kind: "web", address: "https://canvas.example.edu/unread" }, "unread");
    first.refreshWordIndex(a.documentId);
    first.refreshWordIndex(b.documentId);
    const before = indexRows(dir);
    first.close();

    const reopened = openStore(dir);
    try {
      expect(indexRows(dir)).toEqual(before);
      expect(matching(dir, "exam")).toEqual([a.documentId, b.documentId].sort());
      expect(reopened.rebuildWordIndex()).toEqual({ status: "ok", indexed: 2, empty: 1 });
      expect(indexRows(dir)).toEqual(before);
      expect(reopened.rebuildWordIndex()).toEqual({ status: "ok", indexed: 2, empty: 1 });
      expect(indexRows(dir)).toEqual(before);
      expect(indexRows(dir).map((row) => row.documentId)).not.toContain(c.documentId);
    } finally {
      reopened.close();
    }
  });

  it("drops a merged-away document and never changes originals or stored passages", () => {
    const dir = libraryDir();
    const store = openStore(dir);
    try {
      const target = save(store, syllabus, "target bytes");
      read(store, target.versionId, "success", [page("Lab one due Friday.", 1)]);
      const source = save(store, schedule, "source bytes");
      read(store, source.versionId, "success", [page("Lab two due Sunday.", 1)]);
      store.rebuildWordIndex();
      const passagesBefore = store.listCitablePassages(source.versionId);

      store.mergeInto(target.documentId, source.documentId, "Same document.");
      store.refreshWordIndex(source.documentId);
      store.refreshWordIndex(target.documentId);

      const rows = indexRows(dir);
      expect(rows.map((row) => row.documentId)).toEqual([target.documentId]);
      expect(rows[0]?.versionId).toBe(source.versionId);
      expect(matching(dir, "sunday")).toEqual([target.documentId]);
      expect(store.listCitablePassages(source.versionId)).toEqual(passagesBefore);
      expect(Buffer.from(store.openBytes(target.versionId) ?? [])).toEqual(
        Buffer.from("target bytes"),
      );
    } finally {
      store.close();
    }
  });
});
