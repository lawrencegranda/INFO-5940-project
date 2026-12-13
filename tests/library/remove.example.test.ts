import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { openStore, sha256, type LibraryStore } from "../../src/library/store.ts";

// Follow-up plan Step 1: POST /documents/:documentId/remove and
// store.removeDocument remove one document and everything that belongs only
// to it, in one transaction.

const info: Course = { id: "info-5940", title: "INFO 5940" };
const idle: TextExtractor = {
  read: async () => ({ status: "success", text: "", reason: null }),
};
const DAY = "2026-12-13";

function library(): { dir: string; store: LibraryStore; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "course-copilot-remove-"));
  const store = openStore(dir);
  return {
    dir,
    store,
    cleanup() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function addRead(
  store: LibraryStore,
  course: Course | null,
  address: string,
  text: string,
) {
  const saved = store.save({
    place: { kind: "web", address },
    bytes: Buffer.from(`bytes of ${address}`),
    course,
    failureReason: null,
    day: DAY,
  });
  if (!saved.stored) throw new Error("Expected the original to be stored.");
  store.recordExtraction(
    saved.versionId,
    {
      status: "success",
      text,
      passages: [{ text, location: { kind: "page", page: 1 } }],
      reason: null,
    },
    DAY,
  );
  store.refreshWordIndex(saved.documentId);
  return saved;
}

async function withServer(
  store: LibraryStore,
  run: (base: string) => Promise<void>,
) {
  const server = await startLibraryServer(
    { store, gate: createCourseGate(store), jobs: createJobRunner(store, idle) },
    0,
  );
  try {
    await run(`http://127.0.0.1:${server.port}`);
  } finally {
    await server.close();
  }
}

function rowsFor(dir: string, documentId: string): Record<string, number> {
  const database = new DatabaseSync(join(dir, "library.sqlite"));
  try {
    const count = (sql: string) =>
      (database.prepare(sql).get(documentId) as { n: number }).n;
    return {
      documents: count("SELECT COUNT(*) AS n FROM documents WHERE id = ?"),
      places: count("SELECT COUNT(*) AS n FROM places WHERE document_id = ?"),
      versions: count("SELECT COUNT(*) AS n FROM versions WHERE document_id = ?"),
      jobs: count("SELECT COUNT(*) AS n FROM jobs WHERE document_id = ?"),
      notices: count("SELECT COUNT(*) AS n FROM notices WHERE document_id = ?"),
      facts: count("SELECT COUNT(*) AS n FROM course_facts WHERE document_id = ?"),
      summaries: count(
        "SELECT COUNT(*) AS n FROM document_summaries WHERE document_id = ?",
      ),
      builds: count("SELECT COUNT(*) AS n FROM knowledge_builds WHERE document_id = ?"),
      index: count("SELECT COUNT(*) AS n FROM word_index WHERE document_id = ?"),
    };
  } finally {
    database.close();
  }
}

function orphanReads(dir: string): number {
  const database = new DatabaseSync(join(dir, "library.sqlite"));
  try {
    const reads = database
      .prepare(
        `SELECT COUNT(*) AS n FROM text_reads
         WHERE version_id NOT IN (SELECT id FROM versions)`,
      )
      .get() as { n: number };
    const passages = database
      .prepare(
        `SELECT COUNT(*) AS n FROM passages
         WHERE text_read_id NOT IN (SELECT id FROM text_reads)`,
      )
      .get() as { n: number };
    return reads.n + passages.n;
  } finally {
    database.close();
  }
}

describe("remove a document (follow-up Step 1)", () => {
  it("removes the document from the course list, word search and passages, and nothing else", async () => {
    const { dir, store, cleanup } = library();
    try {
      const gone = addRead(store, info, "https://canvas.example.edu/files/1", "Assignment 2 is due December 16");
      const kept = addRead(store, info, "https://canvas.example.edu/files/2", "Assignment 3 is due December 20");
      store.flagPair(info.id, gone.documentId, "These files share many words.");
      expect(
        store.saveFacts(gone.documentId, gone.versionId, [
          { subject: "Assignment 2", value: "December 16", role: "staff", passage: 0, capturedAt: DAY, origin: "rule" },
        ], DAY),
      ).toEqual({ saved: true });
      expect(
        store.saveSummary(gone.documentId, gone.versionId, { text: "Due dates.", passages: [0], model: "test" }, DAY),
      ).toEqual({ saved: true });
      const goneRead = store.selectedRead(gone.documentId);
      if (!goneRead) throw new Error("Expected a read.");

      await withServer(store, async (base) => {
        const response = await fetch(`${base}/documents/${gone.documentId}/remove`, { method: "POST" });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ removed: true });

        const list = await (await fetch(`${base}/courses/${info.id}/documents`)).json();
        expect(list.value.map((document: { id: string }) => document.id)).toEqual([kept.documentId]);

        const hits = await (await fetch(`${base}/courses/${info.id}/hits?q=Assignment`)).json();
        expect(hits.status).toBe("ok");
        expect(hits.items.map((item: { ref: { documentId: string } }) => item.ref.documentId)).toEqual([
          kept.documentId,
        ]);

        const own = await fetch(`${base}/courses/${info.id}/documents/${gone.documentId}/passages`);
        expect(own.status).toBe(404);

        const fetched = await (
          await fetch(`${base}/courses/${info.id}/passages`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              refs: [{
                documentId: gone.documentId,
                versionId: goneRead.versionId,
                textReadId: goneRead.textReadId,
                passageId: goneRead.passages[0].passageId,
              }],
            }),
          })
        ).json();
        expect(fetched.items).toEqual([]);
      });

      expect(rowsFor(dir, gone.documentId)).toEqual({
        documents: 0, places: 0, versions: 0, jobs: 0, notices: 0,
        facts: 0, summaries: 0, builds: 0, index: 0,
      });
      expect(orphanReads(dir)).toBe(0);
      expect(existsSync(join(dir, "originals", sha256(Buffer.from("bytes of https://canvas.example.edu/files/1"))))).toBe(false);
      // The other document is untouched.
      expect(rowsFor(dir, kept.documentId)).toMatchObject({ documents: 1, places: 1, versions: 1, index: 1 });
      expect(store.openBytes(kept.versionId)).not.toBeNull();
      expect(store.listCourses()).toEqual([info]);
    } finally {
      cleanup();
    }
  });

  it("removes an inbox document and every saved copy of it", async () => {
    const { dir, store, cleanup } = library();
    try {
      const address = "https://canvas.example.edu/courses/1/files/16272113";
      const first = store.save({ place: { kind: "web", address }, bytes: Buffer.from("preview one"), course: null, failureReason: null, day: DAY });
      const second = store.save({ place: { kind: "web", address }, bytes: Buffer.from("preview two"), course: null, failureReason: null, day: DAY });
      if (!first.stored || !second.stored) throw new Error("Expected both copies.");
      expect(second.documentId).toBe(first.documentId);
      expect(store.listVersions(first.documentId)).toHaveLength(2);

      expect(store.removeDocument(first.documentId)).toBe(true);
      expect(store.listInbox()).toEqual([]);
      for (const bytes of ["preview one", "preview two"]) {
        expect(existsSync(join(dir, "originals", sha256(Buffer.from(bytes))))).toBe(false);
      }
      // Saving the same place again starts a new document with its own original.
      const again = store.save({ place: { kind: "web", address }, bytes: Buffer.from("preview one"), course: null, failureReason: null, day: DAY });
      if (!again.stored) throw new Error("Expected a new save.");
      expect(again.documentId).not.toBe(first.documentId);
      expect(Buffer.from(store.openBytes(again.versionId) ?? []).toString()).toBe("preview one");
    } finally {
      cleanup();
    }
  });

  it("never deletes an original that another document still uses", () => {
    const { dir, store, cleanup } = library();
    try {
      // The library keeps one version per byte hash: the same bytes saved at
      // a second place join the first document instead of making a new one.
      // So no other document can hold the bytes of the removed one.
      const shared = Buffer.from("same bytes");
      const first = store.save({ place: { kind: "web", address: "https://example.edu/a" }, bytes: shared, course: null, failureReason: null, day: DAY });
      const elsewhere = store.save({ place: { kind: "web", address: "https://example.edu/b" }, bytes: shared, course: null, failureReason: null, day: DAY });
      const other = store.save({ place: { kind: "web", address: "https://example.edu/c" }, bytes: Buffer.from("other bytes"), course: null, failureReason: null, day: DAY });
      if (!first.stored || !elsewhere.stored || !other.stored) throw new Error("Expected saves.");
      expect(elsewhere.documentId).toBe(first.documentId);
      expect(store.getDocument(first.documentId)?.places).toHaveLength(2);

      expect(store.removeDocument(other.documentId)).toBe(true);
      expect(existsSync(join(dir, "originals", sha256(shared)))).toBe(true);
      expect(Buffer.from(store.openBytes(first.versionId) ?? []).toString()).toBe("same bytes");
      expect(store.listInbox().map((document) => document.id)).toEqual([first.documentId]);
    } finally {
      cleanup();
    }
  });

  it("answers 404 when the document is already gone", async () => {
    const { store, cleanup } = library();
    try {
      const saved = addRead(store, null, "https://example.edu/once", "once");
      await withServer(store, async (base) => {
        const first = await fetch(`${base}/documents/${saved.documentId}/remove`, { method: "POST" });
        expect(first.status).toBe(200);
        const second = await fetch(`${base}/documents/${saved.documentId}/remove`, { method: "POST" });
        expect(second.status).toBe(404);
        expect(await second.json()).toEqual({ found: false });
        const unknown = await fetch(`${base}/documents/no-such-file/remove`, { method: "POST" });
        expect(unknown.status).toBe(404);
      });
    } finally {
      cleanup();
    }
  });

  it("keeps a course listed after its last file is removed", async () => {
    const { store, cleanup } = library();
    try {
      const only = addRead(store, info, "https://canvas.example.edu/files/only", "Syllabus");
      expect(store.removeDocument(only.documentId)).toBe(true);
      await withServer(store, async (base) => {
        expect(await (await fetch(`${base}/courses`)).json()).toEqual([info]);
        const list = await fetch(`${base}/courses/${info.id}/documents`);
        expect(list.status).toBe(200);
        expect((await list.json()).value).toEqual([]);
        const hits = await (await fetch(`${base}/courses/${info.id}/hits?q=Syllabus`)).json();
        expect(hits).toMatchObject({ status: "ok", items: [] });
      });
    } finally {
      cleanup();
    }
  });

  it("leaves nothing behind when a read finishes after the removal", async () => {
    const { dir, store, cleanup } = library();
    try {
      let release: () => void = () => {};
      const slow: TextExtractor = {
        read: () =>
          new Promise((resolve) => {
            release = () => resolve({ status: "success", text: "late text", reason: null });
          }),
      };
      const saved = store.save({
        place: { kind: "web", address: "https://example.edu/slow" },
        bytes: Buffer.from("slow file"),
        course: info,
        failureReason: null,
        day: DAY,
      });
      if (!saved.stored || !saved.jobId) throw new Error("Expected a job.");
      const running = createJobRunner(store, slow).schedule(saved.jobId);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(store.removeDocument(saved.documentId)).toBe(true);
      release();
      await running;
      expect(rowsFor(dir, saved.documentId)).toMatchObject({ documents: 0, versions: 0, jobs: 0, index: 0 });
      expect(orphanReads(dir)).toBe(0);
      expect(store.getJob(saved.jobId)).toBeNull();
    } finally {
      cleanup();
    }
  });
});
