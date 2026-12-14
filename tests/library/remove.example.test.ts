import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { openStore, sha256, type LibraryStore } from "../../src/library/store.ts";
import { WORD_INDEX_DIRTY_TABLE, WORD_INDEX_STATE_TABLE } from "../../src/library/index/word-index.ts";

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
        const response = await fetch(`${base}/documents/${gone.documentId}/remove`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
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
        const jsonPost = {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        };
        const first = await fetch(`${base}/documents/${saved.documentId}/remove`, jsonPost);
        expect(first.status).toBe(200);
        const second = await fetch(`${base}/documents/${saved.documentId}/remove`, jsonPost);
        expect(second.status).toBe(404);
        expect(await second.json()).toEqual({ found: false });
        const unknown = await fetch(`${base}/documents/no-such-file/remove`, jsonPost);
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

  it("rejects cross-origin and form browser POSTs on /remove while allowing same-origin JSON", async () => {
    const { store, cleanup } = library();
    try {
      const saved = addRead(store, info, "https://example.edu/csrf", "Syllabus");
      await withServer(store, async (base) => {
        const port = new URL(base).port;
        const badOrigin = await fetch(`${base}/documents/${saved.documentId}/remove`, {
          method: "POST",
          headers: { origin: "https://evil.example", "content-type": "application/json" },
          body: "{}",
        });
        expect(badOrigin.status).toBe(403);

        const badFetchSite = await fetch(`${base}/documents/${saved.documentId}/remove`, {
          method: "POST",
          headers: {
            origin: `http://127.0.0.1:${port}`,
            "sec-fetch-site": "cross-site",
            "content-type": "application/json",
          },
          body: "{}",
        });
        expect(badFetchSite.status).toBe(403);

        const formPost = await fetch(`${base}/documents/${saved.documentId}/remove`, {
          method: "POST",
          headers: {
            origin: `http://127.0.0.1:${port}`,
            "sec-fetch-site": "same-origin",
            "content-type": "application/x-www-form-urlencoded",
          },
          body: "",
        });
        expect(formPost.status).toBe(403);
        const bareFormPost = await fetch(`${base}/documents/${saved.documentId}/remove`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: "",
        });
        expect(bareFormPost.status).toBe(403);
        expect(store.getDocument(saved.documentId)).not.toBeNull();

        const good = await fetch(`${base}/documents/${saved.documentId}/remove`, {
          method: "POST",
          headers: {
            origin: `http://127.0.0.1:${port}`,
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: "{}",
        });
        expect(good.status).toBe(200);
        expect(await good.json()).toEqual({ removed: true });
      });
    } finally {
      cleanup();
    }
  });

  it("persists pending original deletion on unlink failure and sweeps it on reopen", () => {
    const { dir, store, cleanup } = library();
    const originalsDir = join(dir, "originals");
    try {
      const saved = addRead(store, info, "https://example.edu/locked", "Locked original");
      const hash = sha256(Buffer.from("bytes of https://example.edu/locked"));
      const originalPath = join(originalsDir, hash);
      expect(existsSync(originalPath)).toBe(true);

      chmodSync(originalsDir, 0o555);
      try {
        expect(store.removeDocument(saved.documentId)).toBe(true);
        expect(store.getDocument(saved.documentId)).toBeNull();
        expect(existsSync(originalPath)).toBe(true);
      } finally {
        chmodSync(originalsDir, 0o755);
      }
      const reopened = openStore(dir);
      try {
        expect(existsSync(originalPath)).toBe(false);
      } finally {
        reopened.close();
      }

      // Two connections: removing/sweeping on store B after store A saves the same bytes never deletes A's original
      const storeB = openStore(dir);
      try {
        const resaved = store.save({
          place: { kind: "web", address: "https://example.edu/resaved" },
          bytes: Buffer.from("shared across connections"),
          course: info,
          failureReason: null,
          day: DAY,
        });
        expect(resaved.stored).toBe(true);
        const sharedHash = sha256(Buffer.from("shared across connections"));
        expect(storeB.removeDocument(resaved.documentId)).toBe(true);
        const resaved2 = store.save({
          place: { kind: "web", address: "https://example.edu/resaved2" },
          bytes: Buffer.from("shared across connections"),
          course: info,
          failureReason: null,
          day: DAY,
        });
        expect(resaved2.stored).toBe(true);
        expect(existsSync(join(originalsDir, sharedHash))).toBe(true);

        // Hold a pending unlink across a same-hash resave on another connection before sweeping
        const queuedBytes = Buffer.from("queued unlink across resave");
        const queuedHash = sha256(queuedBytes);
        const queuedPath = join(originalsDir, queuedHash);
        const queuedFirst = store.save({
          place: { kind: "web", address: "https://example.edu/queued-first" },
          bytes: queuedBytes,
          course: info,
          failureReason: null,
          day: DAY,
        });
        if (!queuedFirst.stored) throw new Error("expected queuedFirst");
        chmodSync(originalsDir, 0o555);
        try {
          expect(storeB.removeDocument(queuedFirst.documentId)).toBe(true);
        } finally {
          chmodSync(originalsDir, 0o755);
        }
        // Re-save the same bytes before any sweep drains pending_original_deletes.
        const queuedSecond = store.save({
          place: { kind: "web", address: "https://example.edu/queued-second" },
          bytes: queuedBytes,
          course: info,
          failureReason: null,
          day: DAY,
        });
        expect(queuedSecond.stored).toBe(true);
        // Trigger a sweep on storeB (reopen) and verify the newly referenced original stays intact and readable.
        const swept = openStore(dir);
        try {
          expect(existsSync(queuedPath)).toBe(true);
          expect(readFileSync(queuedPath)).toEqual(queuedBytes);
        } finally {
          swept.close();
        }

        // Concurrent recordExtraction after removeDocument leaves no orphan reads/passages
        const docB = store.save({
          place: { kind: "web", address: "https://example.edu/concurrent-extract" },
          bytes: Buffer.from("extract target"),
          course: info,
          failureReason: null,
          day: DAY,
        });
        if (!docB.stored) throw new Error("expected docB");
        expect(storeB.removeDocument(docB.documentId)).toBe(true);
        store.recordExtraction(
          docB.versionId,
          { status: "success", text: "stale text", passages: [{ text: "stale text", location: { kind: "page", page: 1 } }], reason: null },
          DAY,
        );
        expect(orphanReads(dir)).toBe(0);

        // Saving identical bytes from a previously saved address aligns places.document_id with saveResult.documentId
        const firstAddr = "https://example.edu/orig-place";
        const ownerA = store.save({
          place: { kind: "web", address: firstAddr },
          bytes: Buffer.from("version A"),
          course: info,
          failureReason: null,
          day: DAY,
        });
        const ownerB = store.save({
          place: { kind: "web", address: "https://example.edu/second-place" },
          bytes: Buffer.from("version B"),
          course: info,
          failureReason: null,
          day: DAY,
        });
        if (!ownerA.stored || !ownerB.stored) throw new Error("expected owners");
        const moved = store.save({
          place: { kind: "web", address: firstAddr },
          bytes: Buffer.from("version B"),
          course: info,
          failureReason: null,
          day: "2026-12-14",
        });
        if (!moved.stored) throw new Error("expected moved");
        expect(moved.documentId).toBe(ownerB.documentId);
        expect(store.findWebPlace(firstAddr)?.documentId).toBe(moved.documentId);

        // Concurrent saveFacts / saveSummary after removeDocument leaves no orphan knowledge rows
        const docC = addRead(store, info, "https://example.edu/knowledge-race", "Midterm is May 10.");
        expect(storeB.removeDocument(docC.documentId)).toBe(true);
        expect(
          store.saveFacts(
            docC.documentId,
            docC.versionId,
            [{ subject: "midterm", value: "May 10", role: "staff", passage: 0, capturedAt: DAY, origin: "rule" }],
            DAY,
          ).saved,
        ).toBe(false);
        expect(
          store.saveSummary(docC.documentId, docC.versionId, { text: "Midterm.", passages: [0], model: "test" }, DAY).saved,
        ).toBe(false);
        expect(rowsFor(dir, docC.documentId)).toMatchObject({ facts: 0, summaries: 0, builds: 0 });

        // Interleaved flagPair on store A after store B removes the document leaves zero orphan duplicate notices
        const docD = addRead(store, info, "https://example.edu/flag-race", "Overlap text.");
        expect(storeB.removeDocument(docD.documentId)).toBe(true);
        store.flagPair(info.id, docD.documentId, "Flag after remove");
        expect(rowsFor(dir, docD.documentId).notices).toBe(0);

        // Removing a document while the word index is incomplete leaves zero dirty rows for that deleted document
        const docE = addRead(store, info, "https://example.edu/incomplete-remove", "Incomplete remove text.");
        const inspectDb = new DatabaseSync(join(dir, "library.sqlite"));
        try {
          inspectDb.exec(`UPDATE ${WORD_INDEX_STATE_TABLE} SET complete = 0 WHERE singleton = 1`);
          expect(store.removeDocument(docE.documentId)).toBe(true);
          const dirtyRow = inspectDb
            .prepare(`SELECT COUNT(*) AS count FROM ${WORD_INDEX_DIRTY_TABLE} WHERE document_id = ?`)
            .get(docE.documentId) as { count: number };
          expect(dirtyRow.count).toBe(0);
        } finally {
          inspectDb.close();
        }

        // Medium 13: removeDocumentChecked returns conflict when a newer copy was saved after confirmation opened
        const docF = addRead(store, info, "https://example.edu/conflict-remove", "Copy 1 text.");
        const secondCopy = store.save({
          place: { kind: "web", address: "https://example.edu/conflict-remove" },
          bytes: Buffer.from("Copy 2 text."),
          course: info,
          failureReason: null,
          day: "2026-12-15",
        });
        if (!secondCopy.stored) throw new Error("expected secondCopy");
        expect(store.removeDocumentChecked(docF.documentId, 1)).toEqual({
          removed: false,
          reason: "conflict",
          copies: 2,
          revision: 2,
          currentVersionId: secondCopy.versionId,
        });
        expect(store.getDocument(docF.documentId)?.copies).toBe(2);
        expect(store.removeDocumentChecked(docF.documentId, 2)).toEqual({ removed: true });

        // PR32 Medium 1: same-count updates (metadata revision bump or switching current version)
        // are caught by expectedRevision and expectedCurrentVersionId.
        const docG = addRead(store, info, "https://example.edu/same-count", "Version A");
        const docGCopy2 = store.save({
          place: { kind: "web", address: "https://example.edu/same-count" },
          bytes: Buffer.from("Version B"),
          course: info,
          failureReason: null,
          day: "2026-12-15",
        });
        if (!docGCopy2.stored) throw new Error("expected docGCopy2");
        const beforeEdit = store.getDocument(docG.documentId)!;
        const edited = store.updateMetadata(docG.documentId, {
          title: "Edited title",
          folder: "",
          tags: [],
          authorityNote: "",
          course: info,
          expectedRevision: beforeEdit.revision,
        });
        expect(edited.kind).toBe("ok");
        expect(
          store.removeDocumentChecked(docG.documentId, {
            expectedCopies: beforeEdit.copies,
            expectedRevision: beforeEdit.revision,
            expectedCurrentVersionId: beforeEdit.currentVersionId,
          }),
        ).toEqual({
          removed: false,
          reason: "conflict",
          copies: 2,
          revision: beforeEdit.revision + 1,
          currentVersionId: docGCopy2.versionId,
        });
        // Switch current version back to Version A without adding a copy. The revision still advances.
        const switchBack = store.save({
          place: { kind: "web", address: "https://example.edu/same-count" },
          bytes: Buffer.from(`bytes of https://example.edu/same-count`),
          course: info,
          failureReason: null,
          day: "2026-12-15",
        });
        if (!switchBack.stored) throw new Error("expected switchBack");
        expect(store.getDocument(docG.documentId)?.revision).toBe(beforeEdit.revision + 2);
        expect(
          store.removeDocumentChecked(docG.documentId, {
            expectedCopies: 2,
            expectedRevision: beforeEdit.revision + 2,
            expectedCurrentVersionId: docGCopy2.versionId,
          }),
        ).toEqual({
          removed: false,
          reason: "conflict",
          copies: 2,
          revision: beforeEdit.revision + 2,
          currentVersionId: docG.versionId,
        });
        expect(
          store.removeDocumentChecked(docG.documentId, {
            expectedCopies: 2,
            expectedRevision: beforeEdit.revision + 2,
            expectedCurrentVersionId: docG.versionId,
          }),
        ).toEqual({ removed: true });

        // PR32 Medium 2: save rollback cleans up unreferenced original through locked pending-delete sweep.
        const rollbackBytes = Buffer.from("rollback-only-original");
        const rollbackHash = sha256(rollbackBytes);
        const rollbackDb = new DatabaseSync(join(dir, "library.sqlite"));
        try {
          rollbackDb.exec("CREATE TRIGGER fail_job_insert BEFORE INSERT ON jobs BEGIN SELECT RAISE(FAIL, 'Injected save failure'); END");
          expect(() =>
            store.save({
              place: { kind: "web", address: "https://example.edu/rollback-test" },
              bytes: rollbackBytes,
              course: info,
              failureReason: null,
              day: "2026-12-15",
            }),
          ).toThrow("Injected save failure");
          expect(existsSync(join(dir, "originals", rollbackHash))).toBe(false);
        } finally {
          rollbackDb.exec("DROP TRIGGER IF EXISTS fail_job_insert");
          rollbackDb.close();
        }
      } finally {
        storeB.close();
      }
    } finally {
      chmodSync(originalsDir, 0o755);
      cleanup();
    }
  });
});
