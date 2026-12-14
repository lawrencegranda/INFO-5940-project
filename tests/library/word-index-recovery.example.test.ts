import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createJobRunner } from "../../src/library/jobs.ts";
import { searchCourse } from "../../src/library/query/word-search.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function libraryDir() {
  const dir = mkdtempSync(join(tmpdir(), "word-index-recovery-"));
  dirs.push(dir);
  return dir;
}

function save(store: LibraryStore, name: string, courseId = "info") {
  const saved = store.save({
    place: { kind: "web", address: `https://example.edu/${name}` },
    bytes: Buffer.from(`original-${name}`),
    course: { id: courseId, title: courseId },
    failureReason: null,
    day: "2026-12-09",
  });
  if (!saved.stored || !saved.jobId) throw new Error("Expected a saved original and text-read job.");
  return { ...saved, jobId: saved.jobId };
}

const extractor = (text: string) => ({
  async read() {
    return { status: "success" as const, text, reason: null };
  },
});

describe("word index recovery through the store", () => {
  it("retries a transient index write once without repeating successful extraction", async () => {
    const store = openStore(libraryDir());
    try {
      const saved = save(store, "transient");
      const prepare = DatabaseSync.prototype.prepare;
      let indexAttempts = 0;
      vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (this: DatabaseSync, sql) {
        if (/INSERT\s+INTO\s+word_index\s*\(/i.test(sql)) {
          indexAttempts += 1;
          if (indexAttempts === 1) throw new Error("Synthetic transient index failure.");
        }
        return prepare.call(this, sql);
      });
      await createJobRunner(store, extractor("Deadline Monday.")).schedule(saved.jobId);
      expect(indexAttempts).toBe(2);
      expect(store.getJob(saved.jobId)).toMatchObject({ status: "succeeded", attempts: 1, message: null });
      expect(searchCourse(store, { courseId: "info", query: "monday" }).items.map((hit) => hit.ref.documentId))
        .toEqual([saved.documentId]);
    } finally {
      store.close();
    }
  });

  it("keeps an exhausted index failure visible and recoverable, including after restart", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = libraryDir();
    let store = openStore(dir);
    const raw = new DatabaseSync(join(dir, "library.sqlite"));
    try {
      const other = save(store, "other", "other-course");
      await createJobRunner(store, extractor("Deadline Tuesday.")).schedule(other.jobId);
      const saved = save(store, "persistent");
      raw.exec(`CREATE TRIGGER fail_word_index BEFORE INSERT ON word_index_content
        BEGIN SELECT RAISE(FAIL, 'Synthetic index write failure.'); END`);
      await createJobRunner(store, extractor("Deadline Monday.")).schedule(saved.jobId);
      expect(store.getJob(saved.jobId)).toMatchObject({ status: "succeeded", attempts: 1, message: null });
      expect(Buffer.from(store.openBytes(saved.versionId)!)).toEqual(Buffer.from("original-persistent"));
      expect(store.searchableText(saved.documentId)).toBe("Deadline Monday.");
      const unavailable = { status: "index_unavailable", mode: "keyword", items: [] };
      expect(searchCourse(store, { courseId: "info", query: "monday" })).toEqual(unavailable);
      // Document reads keep their existing shape: no index notice is added.
      expect(store.getDocument(saved.documentId)?.notices).toEqual([]);
      expect(searchCourse(store, { courseId: "other-course", query: "tuesday" }).items).toHaveLength(1);
      const current = store.getDocument(saved.documentId)!;
      store.updateMetadata(saved.documentId, {
        expectedRevision: current.revision, title: "", folder: "", tags: [], authorityNote: "", course: null,
      });
      // Dirty-state visibility follows current membership, including unfiled files.
      expect(searchCourse(store, { courseId: "info", query: "monday" }))
        .toEqual({ status: "ok", mode: "keyword", items: [] });
      store.updateMetadata(saved.documentId, {
        expectedRevision: store.getDocument(saved.documentId)!.revision,
        title: "", folder: "", tags: [], authorityNote: "", course: { id: "info", title: "info" },
      });
      store.close();
      store = openStore(dir);
      expect(searchCourse(store, { courseId: "info", query: "monday" })).toEqual(unavailable);
      expect(searchCourse(store, { courseId: "other-course", query: "tuesday" }).items).toHaveLength(1);
      raw.exec("DROP TRIGGER fail_word_index");
      expect(store.refreshWordIndex(saved.documentId).status).toBe("indexed");
      expect(searchCourse(store, { courseId: "info", query: "monday" }).items.map((hit) => hit.ref.documentId))
        .toEqual([saved.documentId]);
    } finally {
      raw.close();
      store.close();
    }
  });

  it("allows the existing manual text-read retry to repair indexing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = libraryDir();
    const store = openStore(dir);
    const raw = new DatabaseSync(join(dir, "library.sqlite"));
    try {
      const saved = save(store, "manual");
      raw.exec(`CREATE TRIGGER fail_word_index BEFORE INSERT ON word_index_content
        BEGIN SELECT RAISE(FAIL, 'Synthetic index write failure.'); END`);
      const runner = createJobRunner(store, extractor("Quiz Friday."));
      await runner.schedule(saved.jobId);
      expect(searchCourse(store, { courseId: "info", query: "friday" }).status).toBe("index_unavailable");
      raw.exec("DROP TRIGGER fail_word_index");
      await runner.retry(saved.jobId);
      expect(searchCourse(store, { courseId: "info", query: "friday" }).items).toHaveLength(1);
    } finally {
      raw.close();
      store.close();
    }
  });
});

describe("index refill and read failures", () => {
  it("keeps a save to one document's index work and lets the background read refill the index", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = libraryDir();
    const store = openStore(dir);
    const raw = new DatabaseSync(join(dir, "library.sqlite"));
    try {
      const first = save(store, "first");
      await createJobRunner(store, extractor("Deadline Monday.")).schedule(first.jobId);
      raw.exec("UPDATE word_index_state SET complete = 0");
      let refills = 0;
      const prepare = DatabaseSync.prototype.prepare;
      vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (this: DatabaseSync, sql) {
        if (/SELECT id FROM documents ORDER BY id/.test(sql)) refills += 1;
        return prepare.call(this, sql);
      });
      const second = save(store, "second");
      expect(refills).toBe(0);
      expect(searchCourse(store, { courseId: "info", query: "monday" }).status).toBe("index_unavailable");
      await createJobRunner(store, extractor("Quiz Friday.")).schedule(second.jobId);
      expect(refills).toBe(1);
      expect(searchCourse(store, { courseId: "info", query: "monday" }).items).toHaveLength(1);
      expect(searchCourse(store, { courseId: "info", query: "friday" }).items).toHaveLength(1);
    } finally {
      raw.close();
      store.close();
    }
  });

  it("answers only the failed query as unavailable and searches normally on the next one", async () => {
    const store = openStore(libraryDir());
    try {
      const saved = save(store, "busy");
      await createJobRunner(store, extractor("Deadline Monday.")).schedule(saved.jobId);
      const prepare = DatabaseSync.prototype.prepare;
      let failures = 0;
      vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (this: DatabaseSync, sql) {
        if (/word_index MATCH \? AND documents\.course_id/.test(sql) && failures === 0) {
          failures += 1;
          throw new Error("Synthetic busy database.");
        }
        return prepare.call(this, sql);
      });
      expect(searchCourse(store, { courseId: "info", query: "monday" }).status).toBe("index_unavailable");
      expect(failures).toBe(1);
      expect(searchCourse(store, { courseId: "info", query: "monday" }).items).toHaveLength(1);
    } finally {
      store.close();
    }
  });
});

describe("older body-only reads", () => {
  it("leaves a successful read without passages untouched and unsearchable", () => {
    const dir = libraryDir();
    let store = openStore(dir);
    const saved = save(store, "legacy");
    store.close();
    const body = "Legacy deadline Monday.";
    const raw = new DatabaseSync(join(dir, "library.sqlite"));
    try {
      raw.prepare(`INSERT INTO text_reads (id, version_id, status, body, reason, created_on)
        VALUES ('legacy-success', ?, 'success', ?, NULL, '2026-12-08')`).run(saved.versionId, body);
      store = openStore(dir);
      store.close();
      store = openStore(dir);
      // No passage is written for it: passages stay the extractor's output.
      expect(raw.prepare("SELECT count(*) AS n FROM passages WHERE text_read_id = 'legacy-success'").get())
        .toEqual({ n: 0 });
      expect(raw.prepare("SELECT body FROM text_reads WHERE id = 'legacy-success'").get()).toEqual({ body });
      expect(store.listCitablePassages(saved.versionId)).toEqual([]);
      expect(store.selectedRead(saved.documentId)?.passages).toEqual([]);
      expect(searchCourse(store, { courseId: "info", query: "monday" })).toEqual({ status: "ok", mode: "keyword", items: [] });
    } finally {
      raw.close();
      store.close();
    }
  });
});
