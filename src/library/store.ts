import { createHash, randomUUID } from "node:crypto";
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { canvasAttachment, canvasSource } from "../canvas-file.ts";
import { detectOffice, type OfficeFormat } from "./extraction/detect.ts";
import { hasPdfMagic } from "../pdf-type.ts";
import type {
  Course,
  DocumentMetadata,
  MemoryRow,
  PassageDraft,
  PassageLocation,
  SaveCopy,
  SaveInput,
  SaveResult,
  SavedPlace,
  SourcePlace,
  TextReadStatus,
} from "./domain.ts";
import { placeKey } from "./domain.ts";
import {
  openWordIndex,
  WORD_INDEX_DIRTY_TABLE,
  WORD_INDEX_TABLE,
  type WordIndexReader,
  type WordIndexRebuild,
  type WordIndexRefresh,
} from "./index/word-index.ts";
import type { Claim, PublisherRole } from "./knowledge/precedence.ts";
import { classifySave, decideSameDocument, literalOverlap } from "./rules.ts";

export type MergeCandidate = {
  documentId: string;
  title: string;
  origin: string | null;
  overlap: number;
  currentVersionId: string | null;
  revision: number;
  documentTitle: string;
  folder: string;
  tags: string[];
  authorityNote: string;
};

export type MergeResult =
  | { ok: true }
  | { ok: false; reason: "not-found" | "stale"; revision?: number };

export type StoredDocument = {
  id: string;
  courseId: string | null;
  title: string | null;
  documentTitle: string;
  folder: string;
  tags: string[];
  authorityNote: string;
  revision: number;
  currentVersionId: string | null;
  firstSaved: string | null;
  lastConfirmed: string | null;
  // How many saved copies (versions) the document has, so the page can say
  // what a removal takes with it (follow-up plan Step 2).
  copies: number;
  notices: Array<{ kind: string; message: string }>;
  // Where the file came from, oldest first, so the page can name it (issue 14,
  // 2026-12-09). A web file shows its cleaned address. A local file shows its
  // file name, never its remembered import id. A merged document can have
  // more than one place.
  places: DocumentPlace[];
  // The latest job of each kind that exists for this document, in the order
  // those jobs were made. A kind with no job yet is absent; no empty job is
  // made for it (issue 14, Question 3).
  jobs: DocumentJob[];
};

export type DocumentPlace = {
  kind: "web" | "local";
  label: string;
  // The name the student saw, when the source had one (a Canvas link often
  // says only "download", which is not a file name).
  name?: string;
};

export type DocumentJob = {
  id: string;
  kind: string;
  status: string;
  message: string | null;
  attempts: number;
};

// The job made when a version is saved.
export const TEXT_READ_JOB = "text-read";

export type MetadataUpdate =
  | { kind: "missing" }
  | { kind: "conflict"; revision: number }
  | { kind: "invalid" }
  | { kind: "ok"; document: StoredDocument };

export type StoredVersion = {
  id: string;
  firstSaved: string;
  lastConfirmed: string;
  current: boolean;
  // The newest text-read job for this copy, when one exists.
  textStatus: string | null;
};

export type LibraryJob = {
  id: string;
  kind: string;
  documentId: string;
  versionId: string;
  attempts: number;
  status: string;
  message: string | null;
};

// Course facts and document summaries (M-07; plan Step 8, Decision 3).
// A fact cites a passage by its position in the latest successful read of
// its version. Rows are written for the document's course and version at
// save time. A row whose course or version is no longer the document's
// current one is not returned and its document needs a rebuild (rule 32).
export type FactDraft = {
  subject: string;
  // The item's wording as the page or the model wrote it. The subject groups
  // facts; this keeps what was actually said so two wordings that slug
  // differently can be compared later. Optional so a caller that only has a
  // key can still save one; the store records an empty label then.
  label?: string;
  value: string;
  role: PublisherRole;
  replaces?: string;
  passage: number;
  capturedAt: string;
  origin: "rule" | "model";
};

export type StoredFact = Claim & { quote: string; label: string; origin: "rule" | "model" };

export type SummaryDraft = {
  text: string;
  passages: number[];
  model: string;
};

export type StoredSummary = SummaryDraft & {
  documentId: string;
  versionId: string;
  createdOn: string;
};

export type KnowledgeSave = { saved: true } | { saved: false; reason: string };

export type KnowledgeRebuild = {
  documentId: string;
  versionId: string;
  facts: boolean;
  summary: boolean;
};

// Stable-ID read projection for the word index and exact passage fetch
// (M-06/M-08 plan Step 6, Section 4.1). IDs are the stored UUIDs, never
// positions or rowids. Course membership is not copied here: callers read
// the document's current course at query time.
export type ReadPassage = {
  passageId: string;
  position: number;
  text: string;
  location: PassageLocation;
};

export type SelectedRead = {
  documentId: string;
  versionId: string;
  textReadId: string;
  passages: ReadPassage[];
};

// A version's reading copy. A partial read is shown here and named in
// `reason`. Ask keeps using selectedRead, which stays on a full success.
export type VersionRead = SelectedRead & {
  reason: string | null;
  status: "success" | "partial";
};

export type PassageRef = {
  documentId: string;
  versionId: string;
  textReadId: string;
  passageId: string;
};

export type LibraryStore = {
  save(input: SaveInput): SaveResult;
  listCourses(): Course[];
  createCourses(
    courses: ReadonlyArray<{ title: string }>,
  ): { created: Course[]; courses: Course[] };
  listInbox(): StoredDocument[];
  listCourseDocuments(courseId: string): StoredDocument[];
  getDocument(documentId: string): StoredDocument | null;
  // The document saved from this exact (cleaned) web address, or null.
  findWebPlace(address: string): SavedPlace | null;
  // Removes one document and everything that belongs only to it, in one
  // transaction (follow-up plan Step 1). False when there is no such document.
  removeDocument(documentId: string): boolean;
  removeDocumentChecked(
    documentId: string,
    expected?:
      | number
      | {
          expectedCopies?: number;
          expectedRevision?: number;
          expectedCurrentVersionId?: string | null;
        },
  ):
    | { removed: true }
    | { removed: false; reason: "not-found" }
    | {
        removed: false;
        reason: "conflict";
        copies: number;
        revision: number;
        currentVersionId: string | null;
      };
  updateMetadata(documentId: string, input: DocumentMetadata): MetadataUpdate;
  listVersions(documentId: string): StoredVersion[];
  openBytes(versionId: string): Uint8Array | null;
  searchableText(documentId: string): string | null;
  searchStoredText(
    courseId: string,
    query: string,
  ): Array<{ documentId: string; text: string }>;
  recordExtraction(
    versionId: string,
    draft: {
      status: TextReadStatus;
      text: string;
      reason: string | null;
      passages?: PassageDraft[];
    },
    day: string,
  ): void;
  listPassages(versionId: string): PassageDraft[];
  comparableTexts(
    courseId: string,
    exceptDocumentId: string,
  ): Array<{ documentId: string; text: string }>;
  mergeInto(
    targetDocumentId: string,
    sourceDocumentId: string,
    message: string,
    options?: {
      keepTargetCurrent?: boolean;
      clearSameDocumentFlags?: boolean;
      validate?: {
        courseId: string;
        expectedTargetVersionId: string | null;
        expectedSourceVersionId: string | null;
        expectedTargetRevision?: number;
        expectedSourceRevision?: number;
      };
      metadataChoices?: {
        title?: "target" | "source";
        folder?: "target" | "source";
        authorityNote?: "target" | "source";
      };
    },
  ): MergeResult;
  findMergeCandidates(courseId: string, documentId: string): MergeCandidate[];
  dismissNotice(courseId: string, documentId: string, kind: string): boolean;
  flagPair(courseId: string, documentId: string, message: string): void;
  getJob(jobId: string): LibraryJob | null;
  updateJob(
    jobId: string,
    attempts: number,
    status: string,
    message: string | null,
  ): void;
  resetJob(jobId: string): void;
  listCitablePassages(versionId: string): PassageDraft[];
  listCitablePassagesWithRead(versionId: string): {
    textReadId: string | null;
    passages: PassageDraft[];
  };
  // The current version's latest successful read, with stable IDs, or null.
  selectedRead(documentId: string): SelectedRead | null;
  // One version's successful read. A textReadId pins the page to that read
  // so a later page cannot switch to a newer extraction mid-way.
  versionRead(documentId: string, versionId: string, textReadId?: string): VersionRead | null;
  // Why a version has no readable text: the newest text read's reason, whatever
  // its status, so the file page can say what stopped the read.
  versionReadReason(documentId: string, versionId: string): string | null;
  // One passage of a successful read, only when the whole
  // document/version/read/passage chain matches; otherwise null.
  findPassage(ref: PassageRef): ReadPassage | null;
  // Word index writer (derived FTS5 data; see index/word-index.ts).
  refreshWordIndex(documentId: string): WordIndexRefresh;
  rebuildWordIndex(): WordIndexRebuild;
  // Read-only, course-scoped. The default still requires every word.
  matchWordIndex: WordIndexReader["match"];
  saveFacts(
    documentId: string,
    versionId: string,
    facts: FactDraft[],
    day: string,
    expectedTextReadId?: string | null,
  ): KnowledgeSave;
  listFacts(courseId: string): StoredFact[];
  // The distinct items the course already has, newest label first, for the
  // model's item menu. Read-only and course-scoped.
  listItemLabels(courseId: string, limit?: number): Array<{ key: string; label: string }>;
  saveSummary(
    documentId: string,
    versionId: string,
    summary: SummaryDraft,
    day: string,
  ): KnowledgeSave;
  getSummary(courseId: string, documentId: string): StoredSummary | null;
  listKnowledgeToRebuild(courseId: string): KnowledgeRebuild[];
  close(): void;
};

export function openStore(dataDir: string): LibraryStore {
  mkdirSync(join(dataDir, "originals"), { recursive: true });
  const database = new DatabaseSync(join(dataDir, "library.sqlite"));
  database.exec("PRAGMA foreign_keys = ON");
  database.exec("PRAGMA busy_timeout = 5000");
  database.exec(`
    CREATE TABLE IF NOT EXISTS courses (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      course_id TEXT,
      created_on TEXT NOT NULL,
      doc_title TEXT NOT NULL DEFAULT '',
      folder TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      authority_note TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS places (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      identity TEXT NOT NULL,
      display_name TEXT,
      UNIQUE(kind, identity)
    );
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      byte_hash TEXT NOT NULL UNIQUE,
      first_saved TEXT NOT NULL,
      last_confirmed TEXT NOT NULL,
      current INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS text_reads (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      status TEXT NOT NULL,
      body TEXT NOT NULL,
      reason TEXT,
      created_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS passages (
      id TEXT PRIMARY KEY,
      text_read_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      quote TEXT NOT NULL,
      location_kind TEXT NOT NULL,
      range_start INTEGER,
      range_end INTEGER,
      page INTEGER
    );
    CREATE TABLE IF NOT EXISTS capture_logs (
      id TEXT PRIMARY KEY,
      place_kind TEXT NOT NULL,
      place_identity TEXT NOT NULL,
      reason TEXT NOT NULL,
      recorded_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      status TEXT NOT NULL,
      message TEXT,
      kind TEXT NOT NULL DEFAULT 'text-read'
    );
    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      message TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS course_facts (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      passage INTEGER NOT NULL,
      quote TEXT NOT NULL,
      subject TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      value TEXT NOT NULL,
      role TEXT NOT NULL,
      replaces TEXT,
      captured_at TEXT NOT NULL,
      origin TEXT NOT NULL,
      created_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS document_summaries (
      document_id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      passages TEXT NOT NULL,
      model TEXT NOT NULL,
      created_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS knowledge_builds (
      document_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      course_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      PRIMARY KEY (document_id, kind)
    );
    CREATE TABLE IF NOT EXISTS pending_original_deletes (
      byte_hash TEXT PRIMARY KEY
    );
  `);
  for (const statement of [
    "ALTER TABLE documents ADD COLUMN doc_title TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE documents ADD COLUMN folder TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE documents ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE documents ADD COLUMN authority_note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE documents ADD COLUMN revision INTEGER NOT NULL DEFAULT 1",
    // Jobs saved before job kinds existed were all text reads.
    "ALTER TABLE jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'text-read'",
    "ALTER TABLE places ADD COLUMN last_confirmed TEXT",
    "ALTER TABLE course_facts ADD COLUMN text_read_id TEXT",
    "ALTER TABLE course_facts ADD COLUMN passage_id TEXT",
    // Rows written before labels existed keep an empty label: the wording was
    // never stored and cannot be invented.
    "ALTER TABLE course_facts ADD COLUMN label TEXT NOT NULL DEFAULT ''",
  ]) {
    try {
      database.exec(statement);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("duplicate column")) {
        throw error;
      }
    }
  }
  const wordIndex = openWordIndex(database, (documentId) =>
    selectedReadRow(database, documentId),
  );
  flushPendingOriginalDeletes(database, dataDir);
  // Plan Step 8: the store keeps the derived word index in step with saves,
  // reads and merges, whoever calls them. The index is derived data: a failed
  // refresh never fails the save, read or merge. Index work gets two attempts.
  // An exhausted failure makes search report index_unavailable for that
  // document's course instead of a false empty result.
  //
  // A whole-index refill runs only from the background text-read job or an
  // explicit refresh, never from a save or merge, so those stay one-document
  // work.
  function refreshIndex(documentId: string, rebuildIfNeeded = false): WordIndexRefresh {
    if (rebuildIfNeeded && wordIndex.writer.needsRebuild()) {
      rebuildIndex();
    }
    let result: WordIndexRefresh = {
      status: "unavailable",
      reason: "The word index could not be updated.",
    };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      result = wordIndex.writer.refresh(documentId);
      if (result.status !== "unavailable") return result;
    }
    console.error("Refreshing the word index failed:", result.reason);
    return result;
  }

  function rebuildIndex(): WordIndexRebuild {
    const first = wordIndex.writer.rebuild();
    return first.status === "unavailable" ? wordIndex.writer.rebuild() : first;
  }

  return {
    save(input) {
      const result = saveBytes(database, dataDir, input);
      if (result.stored) {
        // A new current version drops the entry until its own read succeeds.
        refreshIndex(result.documentId);
      }
      return result;
    },
    listCourses() {
      return database
        .prepare("SELECT id, title FROM courses ORDER BY title")
        .all() as Course[];
    },
    createCourses(inputs) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const existing = database
          .prepare("SELECT id, title FROM courses")
          .all() as Course[];
        const usedIds = new Set(existing.map((course) => course.id));
        const usedTitles = new Set(
          existing.map((course) => course.title.trim().toLowerCase()),
        );
        const created: Course[] = [];
        for (const entry of inputs) {
          const title = entry.title.trim();
          if (title === "") continue;
          const titleKey = title.toLowerCase();
          if (usedTitles.has(titleKey)) continue;
          const id = courseIdFromTitle(title, usedIds);
          const info = database
            .prepare("INSERT OR IGNORE INTO courses (id, title) VALUES (?, ?)")
            .run(id, title);
          if (info.changes > 0) {
            usedIds.add(id);
            usedTitles.add(titleKey);
            created.push({ id, title });
          }
        }
        const courses = database
          .prepare("SELECT id, title FROM courses ORDER BY title")
          .all() as Course[];
        database.exec("COMMIT");
        return { created, courses };
      } catch (error) {
        try {
          database.exec("ROLLBACK");
        } catch {
          // Ignore rollback errors if transaction was already closed.
        }
        throw error;
      }
    },
    listInbox() {
      return documentsWhere(database, "documents.course_id IS NULL");
    },
    listCourseDocuments(courseId) {
      return documentsWhere(database, "documents.course_id = ?", courseId);
    },
    getDocument(documentId) {
      return (
        documentsWhere(database, "documents.id = ?", documentId)[0] ?? null
      );
    },
    findWebPlace(address) {
      const place = database
        .prepare(
          "SELECT document_id AS documentId, last_confirmed AS lastConfirmed FROM places WHERE kind = 'web' AND identity = ?",
        )
        .get(address) as { documentId: string; lastConfirmed: string | null } | undefined;
      if (!place) return null;
      const document = documentsWhere(database, "documents.id = ?", place.documentId)[0];
      if (!document) return null;
      return {
        documentId: document.id,
        courseId: document.courseId,
        lastConfirmed: place.lastConfirmed ?? null,
        copies: document.copies,
      };
    },
    removeDocument(documentId) {
      return this.removeDocumentChecked(documentId).removed;
    },
    removeDocumentChecked(documentId, expected) {
      const normalized =
        typeof expected === "number"
          ? { expectedCopies: expected }
          : (expected ?? {});
      const result = deleteDocumentRows(database, documentId, normalized);
      if (!result.deleted) {
        return result.conflict
          ? {
              removed: false,
              reason: "conflict",
              copies: result.conflict.copies,
              revision: result.conflict.revision,
              currentVersionId: result.conflict.currentVersionId,
            }
          : { removed: false, reason: "not-found" };
      }
      // The deleted rows took the entry with them; remove without inserting dirty rows.
      wordIndex.writer.clearDirtyMarker(documentId);
      try {
        flushPendingOriginalDeletes(database, dataDir);
      } catch {
        // Pending hashes stay durably queued in pending_original_deletes.
      }
      return { removed: true };
    },
    updateMetadata(documentId, input) {
      return applyMetadata(database, documentId, input);
    },
    listVersions(documentId) {
      const rows = database
        .prepare(
          `SELECT versions.id AS id, versions.first_saved AS firstSaved,
                  versions.last_confirmed AS lastConfirmed, versions.current AS current,
                  (SELECT jobs.status FROM jobs
                   WHERE jobs.version_id = versions.id AND jobs.kind = 'text-read'
                   ORDER BY jobs.rowid DESC LIMIT 1) AS textStatus
           FROM versions WHERE versions.document_id = ? ORDER BY versions.first_saved, versions.id`,
        )
        .all(documentId) as Array<
        Omit<StoredVersion, "current"> & { current: number }
      >;
      return rows.map((row) => ({ ...row, current: row.current === 1 }));
    },
    openBytes(versionId) {
      const row = database
        .prepare("SELECT byte_hash FROM versions WHERE id = ?")
        .get(versionId) as { byte_hash: string } | undefined;
      if (!row) {
        return null;
      }
      return readFileSync(join(dataDir, "originals", row.byte_hash));
    },
    searchableText(documentId) {
      return latestSuccess(database, documentId);
    },
    searchStoredText(courseId, query) {
      const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
      if (words.length === 0) {
        return [];
      }
      const rows = database
        .prepare(
          "SELECT id FROM documents WHERE course_id = ? ORDER BY created_on, id",
        )
        .all(courseId) as Array<{ id: string }>;
      return rows.flatMap((row) => {
        const text = latestSuccess(database, row.id);
        if (!text) {
          return [];
        }
        const haystack = text.toLowerCase();
        return words.every((word) => haystack.includes(word))
          ? [{ documentId: row.id, text }]
          : [];
      });
    },
    recordExtraction(versionId, draft, day) {
      let ownerDocumentId: string | undefined;
      database.exec("BEGIN IMMEDIATE");
      try {
        // A read that ends after its document was removed leaves nothing behind.
        const version = database
          .prepare("SELECT document_id AS documentId FROM versions WHERE id = ?")
          .get(versionId) as { documentId: string } | undefined;
        if (!version) {
          database.exec("COMMIT");
          return;
        }
        ownerDocumentId = version.documentId;
        const readId = randomUUID();
        const passages = passagesForDraft(draft);
        database
          .prepare(
            "INSERT INTO text_reads (id, version_id, status, body, reason, created_on) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .run(readId, versionId, draft.status, "", draft.reason, day);
        const insert = database.prepare(
          `INSERT INTO passages
           (id, text_read_id, position, quote, location_kind, range_start, range_end, page)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        passages.forEach((passage, position) => {
          insert.run(
            randomUUID(),
            readId,
            position,
            passage.text,
            passage.location.kind,
            passage.location.kind === "range" ? passage.location.start : null,
            passage.location.kind === "range" ? passage.location.end : null,
            passage.location.kind === "page" ? passage.location.page : null,
          );
        });
        markWordIndexDirty(database, ownerDocumentId);
        database.exec("COMMIT");
      } catch (error) {
        try {
          database.exec("ROLLBACK");
        } catch {
          // Ignore rollback errors if transaction was already closed.
        }
        throw error;
      }
      if (ownerDocumentId) {
        // The background read job may also refill an incomplete index.
        refreshIndex(ownerDocumentId, true);
      }
    },
    listPassages(versionId) {
      const rows = database
        .prepare(
          `SELECT passages.quote, passages.location_kind AS locationKind,
                  passages.range_start AS rangeStart, passages.range_end AS rangeEnd,
                  passages.page AS page
           FROM passages
           JOIN text_reads ON text_reads.id = passages.text_read_id
           WHERE text_reads.version_id = ?
           ORDER BY text_reads.created_on, text_reads.id, passages.position`,
        )
        .all(versionId) as Array<{
        quote: string;
        locationKind: string;
        rangeStart: number | null;
        rangeEnd: number | null;
        page: number | null;
      }>;
      return rows.map(rowToPassage);
    },
    comparableTexts(courseId, exceptDocumentId) {
      return courseDocumentTexts(database, courseId, exceptDocumentId);
    },
    mergeInto(targetDocumentId, sourceDocumentId, message, options) {
      if (targetDocumentId === sourceDocumentId) {
        return { ok: false, reason: "not-found" };
      }
      database.exec("BEGIN IMMEDIATE");
      let targetCourseId: string | null = null;
      try {
        const target = database
          .prepare(
            "SELECT course_id, revision, doc_title, folder, tags, authority_note FROM documents WHERE id = ?",
          )
          .get(targetDocumentId) as
          | {
              course_id: string | null;
              revision: number;
              doc_title: string;
              folder: string;
              tags: string;
              authority_note: string;
            }
          | undefined;
        const source = database
          .prepare(
            "SELECT course_id, revision, doc_title, folder, tags, authority_note FROM documents WHERE id = ?",
          )
          .get(sourceDocumentId) as
          | {
              course_id: string | null;
              revision: number;
              doc_title: string;
              folder: string;
              tags: string;
              authority_note: string;
            }
          | undefined;
        if (!target || !source) {
          database.exec("ROLLBACK");
          return { ok: false, reason: "not-found" };
        }
        const targetCurrent = database
          .prepare(
            "SELECT id FROM versions WHERE document_id = ? AND current = 1 LIMIT 1",
          )
          .get(targetDocumentId) as { id: string } | undefined;
        const newer = database
          .prepare(
            "SELECT id FROM versions WHERE document_id = ? AND current = 1 LIMIT 1",
          )
          .get(sourceDocumentId) as { id: string } | undefined;

        if (options?.validate) {
          const {
            courseId,
            expectedTargetVersionId,
            expectedSourceVersionId,
            expectedTargetRevision,
            expectedSourceRevision,
          } = options.validate;
          if (
            target.course_id !== courseId ||
            source.course_id !== courseId
          ) {
            database.exec("ROLLBACK");
            return { ok: false, reason: "not-found" };
          }
          if (
            (targetCurrent?.id ?? null) !== expectedTargetVersionId ||
            (newer?.id ?? null) !== expectedSourceVersionId ||
            (expectedTargetRevision !== undefined &&
              target.revision !== expectedTargetRevision) ||
            (expectedSourceRevision !== undefined &&
              source.revision !== expectedSourceRevision)
          ) {
            database.exec("ROLLBACK");
            return { ok: false, reason: "stale", revision: target.revision };
          }
          const targetText = latestSuccess(database, targetDocumentId);
          const sourceText = latestSuccess(database, sourceDocumentId);
          if (
            !targetText ||
            !sourceText ||
            decideSameDocument({
              sameCourse: true,
              overlap: literalOverlap(targetText, sourceText),
            }).kind !== "flag"
          ) {
            database.exec("ROLLBACK");
            return { ok: false, reason: "stale", revision: target.revision };
          }
        }
        targetCourseId = target.course_id;

        database
          .prepare("UPDATE places SET document_id = ? WHERE document_id = ?")
          .run(targetDocumentId, sourceDocumentId);
        if (options?.keepTargetCurrent) {
          database
            .prepare("UPDATE versions SET current = 0 WHERE document_id = ?")
            .run(sourceDocumentId);
          database
            .prepare("UPDATE versions SET document_id = ? WHERE document_id = ?")
            .run(targetDocumentId, sourceDocumentId);
        } else {
          database
            .prepare("UPDATE versions SET document_id = ? WHERE document_id = ?")
            .run(targetDocumentId, sourceDocumentId);
          database
            .prepare("UPDATE versions SET current = 0 WHERE document_id = ?")
            .run(targetDocumentId);
          if (newer) {
            database
              .prepare("UPDATE versions SET current = 1 WHERE id = ?")
              .run(newer.id);
          }
        }
        database
          .prepare("UPDATE jobs SET document_id = ? WHERE document_id = ?")
          .run(targetDocumentId, sourceDocumentId);
        database
          .prepare("DELETE FROM course_facts WHERE document_id = ?")
          .run(sourceDocumentId);
        database
          .prepare("DELETE FROM document_summaries WHERE document_id = ?")
          .run(sourceDocumentId);
        database
          .prepare("DELETE FROM knowledge_builds WHERE document_id = ?")
          .run(sourceDocumentId);
        database
          .prepare("DELETE FROM notices WHERE document_id = ?")
          .run(sourceDocumentId);
        database
          .prepare("DELETE FROM documents WHERE id = ?")
          .run(sourceDocumentId);

        const titleConflict =
          target.doc_title.trim() !== "" &&
          source.doc_title.trim() !== "" &&
          target.doc_title !== source.doc_title;
        const folderConflict =
          target.folder.trim() !== "" &&
          source.folder.trim() !== "" &&
          target.folder !== source.folder;
        const noteConflict =
          target.authority_note.trim() !== "" &&
          source.authority_note.trim() !== "" &&
          target.authority_note !== source.authority_note;
        if (
          options?.validate &&
          ((titleConflict && !options.metadataChoices?.title) ||
            (folderConflict && !options.metadataChoices?.folder) ||
            (noteConflict && !options.metadataChoices?.authorityNote))
        ) {
          database.exec("ROLLBACK");
          return { ok: false, reason: "stale", revision: target.revision };
        }
        const mergedTitle =
          titleConflict && options?.metadataChoices?.title === "source"
            ? source.doc_title
            : target.doc_title.trim() !== ""
              ? target.doc_title
              : source.doc_title;
        const mergedFolder =
          folderConflict && options?.metadataChoices?.folder === "source"
            ? source.folder
            : target.folder.trim() !== ""
              ? target.folder
              : source.folder;
        const mergedNote =
          noteConflict && options?.metadataChoices?.authorityNote === "source"
            ? source.authority_note
            : target.authority_note.trim() !== ""
              ? target.authority_note
              : source.authority_note;
        const targetTags = parseTags(target.tags);
        const sourceTags = parseTags(source.tags);
        const mergedTags = normalizeTags([...targetTags, ...sourceTags]);
        database
          .prepare(
            "UPDATE documents SET doc_title = ?, folder = ?, tags = ?, authority_note = ?, revision = revision + 1 WHERE id = ?",
          )
          .run(
            mergedTitle,
            mergedFolder,
            JSON.stringify(mergedTags),
            mergedNote,
            targetDocumentId,
          );

        if (options?.clearSameDocumentFlags) {
          const hasRemainingCandidate =
            targetCourseId !== null &&
            findFlaggedMatchIds(database, targetCourseId, targetDocumentId, true).length > 0;
          if (!hasRemainingCandidate) {
            database
              .prepare("DELETE FROM notices WHERE document_id = ? AND kind = 'same-document-flag'")
              .run(targetDocumentId);
          }
        }
        if (targetCourseId) {
          database
            .prepare(
              "INSERT INTO notices (id, course_id, document_id, kind, message) VALUES (?, ?, ?, ?, ?)",
            )
            .run(
              randomUUID(),
              targetCourseId,
              targetDocumentId,
              "same-document",
              message,
            );
        }
        markWordIndexDirty(database, targetDocumentId);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      // The source entry goes away; the target now indexes the newer copy.
      wordIndex.writer.remove(sourceDocumentId);
      refreshIndex(targetDocumentId);
      return { ok: true };
    },
    findMergeCandidates(courseId, documentId) {
      const matches = findFlaggedMatchIds(database, courseId, documentId, false);
      const candidates: MergeCandidate[] = [];
      for (const match of matches) {
        const doc = this.getDocument(match.documentId);
        if (!doc) continue;
        const primaryPlace = doc.places[0];
        const title =
          doc.documentTitle.trim() ||
          primaryPlace?.label.trim() ||
          match.documentId;
        candidates.push({
          documentId: match.documentId,
          title,
          origin: primaryPlace?.label ?? null,
          overlap: match.overlap,
          currentVersionId: doc.currentVersionId,
          revision: doc.revision,
          documentTitle: doc.documentTitle,
          folder: doc.folder,
          tags: doc.tags,
          authorityNote: doc.authorityNote,
        });
      }
      candidates.sort((a, b) => b.overlap - a.overlap || a.title.localeCompare(b.title));
      return candidates;
    },
    dismissNotice(courseId, documentId, kind) {
      const info = database
        .prepare(
          `DELETE FROM notices
           WHERE document_id = ? AND kind = ?
             AND EXISTS (SELECT 1 FROM documents WHERE id = ? AND course_id = ?)`,
        )
        .run(documentId, kind, documentId, courseId);
      return Number(info.changes) > 0;
    },
    flagPair(courseId, documentId, message) {
      database
        .prepare(
          `INSERT INTO notices (id, course_id, document_id, kind, message)
           SELECT ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM documents WHERE id = ? AND course_id = ?)
             AND NOT EXISTS (
               SELECT 1 FROM notices
               WHERE document_id = ? AND kind = 'same-document-flag'
             )`,
        )
        .run(
          randomUUID(),
          courseId,
          documentId,
          "same-document-flag",
          message,
          documentId,
          courseId,
          documentId,
        );
    },
    getJob(jobId) {
      const row = database
        .prepare(
          `SELECT id, kind, document_id AS documentId, version_id AS versionId, attempts, status, message
           FROM jobs WHERE id = ?`,
        )
        .get(jobId) as LibraryJob | undefined;
      return row ?? null;
    },
    updateJob(jobId, attempts, status, message) {
      database
        .prepare(
          "UPDATE jobs SET attempts = ?, status = ?, message = ? WHERE id = ?",
        )
        .run(attempts, status, message, jobId);
    },
    resetJob(jobId) {
      database
        .prepare(
          "UPDATE jobs SET attempts = 0, status = 'pending', message = NULL WHERE id = ?",
        )
        .run(jobId);
    },
    listCitablePassages(versionId) {
      return citablePassages(database, versionId);
    },
    listCitablePassagesWithRead(versionId) {
      const { textReadId, passages } = citablePassagesWithIds(database, versionId);
      return {
        textReadId,
        passages: passages.map(({ passageId: _id, ...draft }) => draft),
      };
    },
    selectedRead(documentId) {
      return selectedReadRow(database, documentId);
    },
    versionRead(documentId, versionId, textReadId) {
      return versionReadRow(database, documentId, versionId, textReadId);
    },
    versionReadReason(documentId, versionId) {
      return versionReadReasonRow(database, documentId, versionId);
    },
    findPassage(ref) {
      return findPassageRow(database, ref);
    },
    refreshWordIndex(documentId) {
      return refreshIndex(documentId, true);
    },
    rebuildWordIndex() {
      return rebuildIndex();
    },
    matchWordIndex: wordIndex.reader.match,
    saveFacts(documentId, versionId, facts, day, expectedTextReadId) {
      return saveFactRows(database, documentId, versionId, facts, day, expectedTextReadId);
    },
    listFacts(courseId) {
      return factRows(database, courseId);
    },
    listItemLabels(courseId, limit = ITEM_MENU_LIMIT) {
      return itemLabelRows(database, courseId, limit);
    },    saveSummary(documentId, versionId, summary, day) {
      return saveSummaryRow(database, documentId, versionId, summary, day);
    },
    getSummary(courseId, documentId) {
      return summaryRow(database, courseId, documentId);
    },
    listKnowledgeToRebuild(courseId) {
      return rebuildRows(database, courseId);
    },
    close() {
      database.close();
    },
  };
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function hasZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

type CanvasKind = "pdf" | OfficeFormat | "zip";

function canvasBytesKind(bytes: Uint8Array): CanvasKind | null {
  if (hasPdfMagic(bytes)) return "pdf";
  if (!hasZipMagic(bytes)) return null;
  return detectOffice(bytes) ?? "zip";
}

// A legacy preview URL might have saved an HTML page, a PDF, or an Office file.
// Only a previous file of the same kind, for the same Canvas attachment, can
// supply its history. Word does not join a spreadsheet or a plain zip.
// A CSV export and a preview page stay separate.
function previousCanvasFile(rows: MemoryRow[], input: SaveInput, dataDir: string): string | undefined {
  if (!input.canvasAttachment || input.place.kind !== "web") return;
  const source = URL.parse(input.place.address);
  const attachment = source && canvasAttachment(source);
  if (!source || !attachment || canvasSource(source, attachment.id) !== source.href) return;
  const kind = canvasBytesKind(input.bytes);
  if (!kind) return;
  const matches = rows.filter(row => {
    if (!row.current || !row.placeKey.startsWith("web:")) return false;
    const saved = URL.parse(row.placeKey.slice(4));
    if (!saved || saved.origin !== source.origin || canvasAttachment(saved)?.id !== attachment.id) return false;
    return originalCanvasKind(join(dataDir, "originals", row.hash)) === kind;
  });
  // An exact canonical match still takes precedence in classifySave.
  if (new Set(matches.map(row => row.documentId)).size === 1) return matches[0].placeKey;
}

// The PDF header can sit behind a byte-order mark or a few leading bytes, so
// the opening window, not just four bytes, is read.
function originalMagic(path: string): Buffer | undefined {
  try {
    const fd = openSync(path, "r");
    try {
      const bytes = Buffer.alloc(1024);
      const read = readSync(fd, bytes, 0, bytes.length, 0);
      return read > 0 ? bytes.subarray(0, read) : undefined;
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

// Office member names sit in the local headers at the start and the central
// directory at the end. A window at each end is enough to tell Word from
// Excel without reading a whole lecture file into memory.
const ORIGINAL_SAMPLE = 256 * 1024;
// A file with many parts has a central directory larger than one window, so a
// failed match re-reads the tail that holds it, still bounded.
const ORIGINAL_TAIL = 4 * 1024 * 1024;

function readWindow(fd: number, size: number, length: number): Uint8Array {
  const buffer = Buffer.alloc(Math.min(length, size));
  const read = readSync(fd, buffer, 0, buffer.length, size - buffer.length);
  return buffer.subarray(0, read);
}

function originalSample(path: string): Uint8Array | undefined {
  try {
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size;
      if (size <= ORIGINAL_SAMPLE * 2) {
        const bytes = Buffer.alloc(size);
        const read = readSync(fd, bytes, 0, size, 0);
        return bytes.subarray(0, read);
      }
      const head = Buffer.alloc(ORIGINAL_SAMPLE);
      const tail = Buffer.alloc(ORIGINAL_SAMPLE);
      const headRead = readSync(fd, head, 0, ORIGINAL_SAMPLE, 0);
      const tailRead = readSync(fd, tail, 0, ORIGINAL_SAMPLE, size - ORIGINAL_SAMPLE);
      const sample = new Uint8Array(headRead + tailRead);
      sample.set(head.subarray(0, headRead), 0);
      sample.set(tail.subarray(0, tailRead), headRead);
      return sample;
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

// The same check on a longer tail, for an office file whose central directory
// is past the short window.
function originalTail(path: string): Uint8Array | undefined {
  try {
    const fd = openSync(path, "r");
    try {
      return readWindow(fd, fstatSync(fd).size, ORIGINAL_TAIL);
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

function originalCanvasKind(path: string): CanvasKind | null {
  const magic = originalMagic(path);
  if (!magic) return null;
  if (hasPdfMagic(magic)) return "pdf";
  if (!hasZipMagic(magic)) return null;
  const sample = originalSample(path);
  if (!sample) return null;
  const found = detectOffice(sample);
  if (found) return found;
  const tail = originalTail(path);
  if (tail) {
    const late = detectOffice(tail);
    if (late) return late;
  }
  return "zip";
}

function saveBytes(
  database: DatabaseSync,
  dataDir: string,
  input: SaveInput,
): SaveResult {
  const day = input.day;
  if (input.bytes.byteLength === 0) {
    const reason = input.failureReason ?? "No bytes arrived.";
    const place = placeParts(input.place);
    database
      .prepare(
        "INSERT INTO capture_logs (id, place_kind, place_identity, reason, recorded_on) VALUES (?, ?, ?, ?, ?)",
      )
      .run(randomUUID(), place.kind, place.identity, reason, day);
    return { stored: false, reason };
  }

  const hash = sha256(input.bytes);
  let wroteOriginal = false;
  database.exec("BEGIN IMMEDIATE");
  try {
    const key = placeKey(input.place);
    const rows = loadRows(database);
    const decision = classifySave(rows, {
      hash,
      placeKey: key,
      previousPlaceKey: previousCanvasFile(rows, input, dataDir),
      day,
      versionId: "",
      documentId: "",
    });

    if (decision.kind === "same-bytes") {
      const priorVersion = database
        .prepare("SELECT current FROM versions WHERE id = ?")
        .get(decision.versionId) as { current: number } | undefined;
      const madeCurrent = priorVersion?.current !== 1;
      database
        .prepare("UPDATE versions SET current = 0 WHERE document_id = ?")
        .run(decision.documentId);
      database
        .prepare(
          "UPDATE versions SET last_confirmed = ?, current = 1 WHERE id = ?",
        )
        .run(day, decision.versionId);
      const attachedNewPlace = attachPlace(database, decision.documentId, input.place, day);
      const filed = fileIfUnfiled(database, decision.documentId, input.course);
      database
        .prepare("DELETE FROM pending_original_deletes WHERE byte_hash = ?")
        .run(hash);
      if (madeCurrent || attachedNewPlace || filed) {
        advanceDocumentRevision(database, decision.documentId);
      }
      if (madeCurrent) {
        markWordIndexDirty(database, decision.documentId);
      }
      const version = database
        .prepare("SELECT first_saved, last_confirmed FROM versions WHERE id = ?")
        .get(decision.versionId) as {
        first_saved: string;
        last_confirmed: string;
      };
      database.exec("COMMIT");
      const copy: SaveCopy = attachedNewPlace
        ? "new"
        : madeCurrent || filed
          ? "new-copy"
          : "same-copy";
      return {
        stored: true,
        documentId: decision.documentId,
        versionId: decision.versionId,
        firstSaved: version.first_saved,
        lastConfirmed: version.last_confirmed,
        jobId: null,
        copy,
      };
    }

    const documentId =
      decision.kind === "new-version" ? decision.documentId : randomUUID();
    if (decision.kind === "new-version") {
      fileIfUnfiled(database, documentId, input.course);
      attachPlace(database, documentId, input.place, day);
      advanceDocumentRevision(database, documentId);
    } else {
      ensureCourse(database, input.course);
      database
        .prepare(
          "INSERT INTO documents (id, course_id, created_on) VALUES (?, ?, ?)",
        )
        .run(documentId, input.course?.id ?? null, day);
      attachPlace(database, documentId, input.place, day);
    }

    const versionId = randomUUID();
    database
      .prepare("UPDATE versions SET current = 0 WHERE document_id = ?")
      .run(documentId);
    database
      .prepare(
        "INSERT INTO versions (id, document_id, byte_hash, first_saved, last_confirmed, current) VALUES (?, ?, ?, ?, ?, 1)",
      )
      .run(versionId, documentId, hash, day, day);
    database
      .prepare("DELETE FROM pending_original_deletes WHERE byte_hash = ?")
      .run(hash);
    const originalPath = join(dataDir, "originals", hash);
    wroteOriginal = true;
    writeFileSync(originalPath, input.bytes);
    const jobId = randomUUID();
    database
      .prepare(
        "INSERT INTO jobs (id, document_id, version_id, attempts, status, message, kind) VALUES (?, ?, ?, 0, 'pending', NULL, ?)",
      )
      .run(jobId, documentId, versionId, TEXT_READ_JOB);
    markWordIndexDirty(database, documentId);
    database.exec("COMMIT");
    return {
      stored: true,
      documentId,
      versionId,
      firstSaved: day,
      lastConfirmed: day,
      jobId,
      copy: decision.kind === "new-version" ? "new-copy" : "new",
    };
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction was already closed.
    }
    try {
      if (wroteOriginal) {
        flushPendingOriginalDeletes(database, dataDir, hash);
      }
    } catch {
      // Best-effort cleanup of an uncommitted original file.
    }
    throw error;
  }
}

function markWordIndexDirty(database: DatabaseSync, documentId: string): void {
  const hasDirtyTable = database
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(WORD_INDEX_DIRTY_TABLE);
  if (hasDirtyTable) {
    database
      .prepare(`INSERT OR IGNORE INTO ${WORD_INDEX_DIRTY_TABLE} (document_id) VALUES (?)`)
      .run(documentId);
  }
}

// Deletes the document's own rows inside a write transaction and reports
// whether removal succeeded or hit a copy/revision/version conflict.
function deleteDocumentRows(
  database: DatabaseSync,
  documentId: string,
  expected: {
    expectedCopies?: number;
    expectedRevision?: number;
    expectedCurrentVersionId?: string | null;
  } = {},
):
  | { deleted: true }
  | {
      deleted: false;
      conflict?: {
        copies: number;
        revision: number;
        currentVersionId: string | null;
      };
    } {
  const versionsOf = "SELECT id FROM versions WHERE document_id = ?";
  const readsOf = `SELECT id FROM text_reads WHERE version_id IN (${versionsOf})`;
  const baseStatements = [
    `DELETE FROM passages WHERE text_read_id IN (${readsOf})`,
    `DELETE FROM text_reads WHERE version_id IN (${versionsOf})`,
    "DELETE FROM course_facts WHERE document_id = ?",
    "DELETE FROM document_summaries WHERE document_id = ?",
    "DELETE FROM knowledge_builds WHERE document_id = ?",
    "DELETE FROM jobs WHERE document_id = ?",
    "DELETE FROM notices WHERE document_id = ?",
    "DELETE FROM places WHERE document_id = ?",
    "DELETE FROM versions WHERE document_id = ?",
    "DELETE FROM documents WHERE id = ?",
  ];
  database.exec("BEGIN IMMEDIATE");
  try {
    const docRow = database
      .prepare("SELECT revision FROM documents WHERE id = ?")
      .get(documentId) as { revision: number } | undefined;
    if (!docRow) {
      database.exec("COMMIT");
      return { deleted: false };
    }
    if (
      expected.expectedCopies !== undefined ||
      expected.expectedRevision !== undefined ||
      expected.expectedCurrentVersionId !== undefined
    ) {
      const copyRow = database
        .prepare("SELECT COUNT(*) AS copies FROM versions WHERE document_id = ?")
        .get(documentId) as { copies: number };
      const currentRow = database
        .prepare("SELECT id FROM versions WHERE document_id = ? AND current = 1 LIMIT 1")
        .get(documentId) as { id: string } | undefined;
      const currentVersionId = currentRow?.id ?? null;
      if (
        (expected.expectedCopies !== undefined && copyRow.copies !== expected.expectedCopies) ||
        (expected.expectedRevision !== undefined && docRow.revision !== expected.expectedRevision) ||
        (expected.expectedCurrentVersionId !== undefined &&
          currentVersionId !== expected.expectedCurrentVersionId)
      ) {
        database.exec("COMMIT");
        return {
          deleted: false,
          conflict: {
            copies: copyRow.copies,
            revision: docRow.revision,
            currentVersionId,
          },
        };
      }
    }
    const statements = [...baseStatements];
    for (const table of [WORD_INDEX_TABLE, WORD_INDEX_DIRTY_TABLE]) {
      if (
        database
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
          .get(table)
      ) {
        statements.push(`DELETE FROM ${table} WHERE document_id = ?`);
      }
    }
    const hashes = (
      database
        .prepare("SELECT byte_hash FROM versions WHERE document_id = ?")
        .all(documentId) as Array<{ byte_hash: string }>
    ).map((row) => row.byte_hash);
    for (const statement of statements) {
      database.prepare(statement).run(documentId);
    }
    for (const hash of new Set(hashes)) {
      const used = database
        .prepare("SELECT 1 FROM versions WHERE byte_hash = ?")
        .get(hash);
      if (!used) {
        database
          .prepare(
            "INSERT OR IGNORE INTO pending_original_deletes (byte_hash) VALUES (?)",
          )
          .run(hash);
      }
    }
    database.exec("COMMIT");
    return { deleted: true };
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction was already closed.
    }
    throw error;
  }
}

// An original file is deleted only when no remaining version uses its bytes.
// Failed unlinks stay queued in pending_original_deletes so later removals or
// restarts can finish cleanup without losing track of orphaned files.
function flushPendingOriginalDeletes(
  database: DatabaseSync,
  dataDir: string,
  extraHash?: string,
): void {
  database.exec("BEGIN IMMEDIATE");
  try {
    if (extraHash !== undefined) {
      database
        .prepare("INSERT OR IGNORE INTO pending_original_deletes (byte_hash) VALUES (?)")
        .run(extraHash);
    }
    const rows = database
      .prepare("SELECT byte_hash AS byteHash FROM pending_original_deletes")
      .all() as Array<{ byteHash: string }>;
    for (const { byteHash } of rows) {
      const used = database
        .prepare("SELECT 1 FROM versions WHERE byte_hash = ?")
        .get(byteHash);
      if (used) {
        database
          .prepare("DELETE FROM pending_original_deletes WHERE byte_hash = ?")
          .run(byteHash);
        continue;
      }
      try {
        rmSync(join(dataDir, "originals", byteHash), { force: true });
        database
          .prepare("DELETE FROM pending_original_deletes WHERE byte_hash = ?")
          .run(byteHash);
      } catch {
        // Keep queued for a subsequent retry when the filesystem recovers.
      }
    }
    database.exec("COMMIT");
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if already rolled back.
    }
    throw error;
  }
}

function loadRows(database: DatabaseSync): MemoryRow[] {
  const versions = database
    .prepare(
      "SELECT id, document_id, byte_hash, first_saved, last_confirmed, current FROM versions",
    )
    .all() as Array<{
    id: string;
    document_id: string;
    byte_hash: string;
    first_saved: string;
    last_confirmed: string;
    current: number;
  }>;
  const places = database
    .prepare("SELECT document_id, kind, identity FROM places")
    .all() as Array<{
    document_id: string;
    kind: string;
    identity: string;
  }>;
  return versions.flatMap((version) => {
    const keys = places
      .filter((place) => place.document_id === version.document_id)
      .map((place) => `${place.kind}:${place.identity}`);
    const placeKeys = keys.length === 0 ? [""] : keys;
    return placeKeys.map((key) => ({
      hash: version.byte_hash,
      placeKey: key,
      documentId: version.document_id,
      versionId: version.id,
      firstSaved: version.first_saved,
      lastConfirmed: version.last_confirmed,
      current: version.current === 1,
    }));
  });
}

function advanceDocumentRevision(database: DatabaseSync, documentId: string): void {
  database
    .prepare("UPDATE documents SET revision = revision + 1 WHERE id = ?")
    .run(documentId);
}

function attachPlace(
  database: DatabaseSync,
  documentId: string,
  place: SourcePlace,
  day: string,
): boolean {
  const parts = placeParts(place);
  const existing = database
    .prepare("SELECT id, document_id FROM places WHERE kind = ? AND identity = ?")
    .get(parts.kind, parts.identity) as { id: string; document_id: string } | undefined;
  if (existing) {
    database
      .prepare("UPDATE places SET document_id = ?, last_confirmed = ?, display_name = COALESCE(display_name, ?) WHERE id = ?")
      .run(documentId, day, parts.displayName, existing.id);
    if (existing.document_id === documentId) return false;
    advanceDocumentRevision(database, existing.document_id);
    return true;
  }
  database
    .prepare(
      "INSERT INTO places (id, document_id, kind, identity, display_name, last_confirmed) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      randomUUID(),
      documentId,
      parts.kind,
      parts.identity,
      parts.displayName,
      day,
    );
  return true;
}

function fileIfUnfiled(
  database: DatabaseSync,
  documentId: string,
  course: Course | null,
): boolean {
  if (!course) {
    return false;
  }
  const row = database
    .prepare("SELECT course_id FROM documents WHERE id = ?")
    .get(documentId) as { course_id: string | null } | undefined;
  if (row?.course_id === null) {
    ensureCourse(database, course);
    database
      .prepare("UPDATE documents SET course_id = ? WHERE id = ?")
      .run(course.id, documentId);
    return true;
  }
  return false;
}

function ensureCourse(database: DatabaseSync, course: Course | null): void {
  if (!course) {
    return;
  }
  database
    .prepare("INSERT OR IGNORE INTO courses (id, title) VALUES (?, ?)")
    .run(course.id, course.title);
}

function courseIdFromTitle(title: string, usedIds: ReadonlySet<string>): string {
  const slug = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  const base =
    Array.from(slug).slice(0, 60).join("").replace(/-+$/g, "") || "course";
  let id = base;
  for (let n = 2; usedIds.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

function placeParts(place: SourcePlace): {
  kind: string;
  identity: string;
  displayName: string | null;
} {
  if (place.kind === "web") {
    const name = place.displayName?.trim() ?? "";
    return { kind: "web", identity: place.address, displayName: name === "" ? null : name.slice(0, 200) };
  }
  return {
    kind: "local",
    identity: place.importIdentity,
    displayName: place.displayName,
  };
}

function documentsWhere(
  database: DatabaseSync,
  clause: string,
  ...params: string[]
): StoredDocument[] {
  const rows = database
    .prepare(
      `SELECT documents.id, documents.course_id AS courseId, courses.title AS title,
              documents.doc_title AS documentTitle, documents.folder AS folder,
              documents.tags AS tagsJson, documents.authority_note AS authorityNote,
              documents.revision AS revision,
              versions.id AS currentVersionId, versions.first_saved AS firstSaved,
              versions.last_confirmed AS lastConfirmed,
              (SELECT COUNT(*) FROM versions AS saved
               WHERE saved.document_id = documents.id) AS copies
       FROM documents
       LEFT JOIN courses ON courses.id = documents.course_id
       LEFT JOIN versions ON versions.document_id = documents.id AND versions.current = 1
       WHERE ${clause}
       ORDER BY documents.created_on, documents.id`,
    )
    .all(...params) as Array<
    Omit<StoredDocument, "notices" | "tags" | "jobs" | "places"> & {
      tagsJson: string;
    }
  >;
  return rows.map((row) => ({
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    documentTitle: row.documentTitle,
    folder: row.folder,
    tags: parseTags(row.tagsJson),
    authorityNote: row.authorityNote,
    revision: row.revision,
    currentVersionId: row.currentVersionId,
    firstSaved: row.firstSaved,
    lastConfirmed: row.lastConfirmed,
    copies: row.copies,
    notices: database
      .prepare(
        `SELECT kind, message FROM notices WHERE rowid IN (
           SELECT MIN(rowid) FROM notices WHERE document_id = ?
           GROUP BY kind, CASE WHEN kind = 'same-document-flag' THEN NULL ELSE message END
         ) ORDER BY rowid`,
      )
      .all(row.id) as Array<{ kind: string; message: string }>,
    places: documentPlaces(database, row.id),
    jobs: latestJobs(database, row.id),
  }));
}

// The places a document was saved from, oldest first. A local place without a
// display name is left out: its identity is only the remembered import id.
function documentPlaces(
  database: DatabaseSync,
  documentId: string,
): DocumentPlace[] {
  const rows = database
    .prepare(
      `SELECT kind, identity, display_name AS displayName FROM places
       WHERE document_id = ? ORDER BY rowid`,
    )
    .all(documentId) as Array<{
    kind: string;
    identity: string;
    displayName: string | null;
  }>;
  return rows.flatMap((row): DocumentPlace[] => {
    if (row.kind === "web") {
      return [{ kind: "web", label: row.identity, ...(row.displayName ? { name: row.displayName } : {}) }];
    }
    if (row.kind === "local" && row.displayName && row.displayName.trim() !== "") {
      return [{ kind: "local", label: row.displayName }];
    }
    return [];
  });
}

function courseDocumentTexts(
  database: DatabaseSync,
  courseId: string,
  exceptDocumentId: string,
): Array<{ documentId: string; text: string }> {
  const rows = database
    .prepare("SELECT id FROM documents WHERE course_id = ? AND id != ?")
    .all(courseId, exceptDocumentId) as Array<{ id: string }>;
  return rows.flatMap((row) => {
    const text = latestSuccess(database, row.id);
    return text === null ? [] : [{ documentId: row.id, text }];
  });
}

function findFlaggedMatchIds(
  database: DatabaseSync,
  courseId: string,
  documentId: string,
  stopAfterFirst: boolean,
): Array<{ documentId: string; overlap: number }> {
  const ownDoc = database
    .prepare("SELECT id FROM documents WHERE id = ? AND course_id = ?")
    .get(documentId, courseId) as { id: string } | undefined;
  if (!ownDoc) return [];
  const ownText = latestSuccess(database, documentId);
  if (!ownText) return [];
  const others = courseDocumentTexts(database, courseId, documentId);
  const matches: Array<{ documentId: string; overlap: number }> = [];
  for (const other of others) {
    const overlap = literalOverlap(ownText, other.text);
    if (decideSameDocument({ sameCourse: true, overlap }).kind === "flag") {
      matches.push({ documentId: other.documentId, overlap });
      if (stopAfterFirst) break;
    }
  }
  return matches;
}

// The newest job of each kind for the document's current version.
function latestJobs(database: DatabaseSync, documentId: string): DocumentJob[] {
  return database
    .prepare(
      `SELECT id, kind, status, message, attempts FROM jobs
       WHERE rowid IN (
         SELECT MAX(rowid) FROM jobs
         WHERE document_id = ?
           AND (
             version_id = (SELECT id FROM versions WHERE document_id = ? AND current = 1 LIMIT 1)
             OR NOT EXISTS (SELECT 1 FROM versions WHERE document_id = ? AND current = 1)
           )
         GROUP BY kind
       )
       ORDER BY rowid`,
    )
    .all(documentId, documentId, documentId) as DocumentJob[];
}

function applyMetadata(
  database: DatabaseSync,
  documentId: string,
  input: DocumentMetadata,
): MetadataUpdate {
  const current = database
    .prepare("SELECT revision, course_id FROM documents WHERE id = ?")
    .get(documentId) as
    | { revision: number; course_id: string | null }
    | undefined;
  if (!current) {
    return { kind: "missing" };
  }
  if (current.revision !== input.expectedRevision) {
    return { kind: "conflict", revision: current.revision };
  }
  if (input.course === null && input.folder !== "") {
    return { kind: "invalid" };
  }
  const tags = normalizeTags(input.tags);
  database.exec("BEGIN");
  try {
    if (input.course) {
      ensureCourse(database, input.course);
    }
    database
      .prepare(
        `UPDATE documents
         SET course_id = ?, doc_title = ?, folder = ?, tags = ?, authority_note = ?, revision = revision + 1
         WHERE id = ? AND revision = ?`,
      )
      .run(
        input.course?.id ?? null,
        input.title,
        input.folder,
        JSON.stringify(tags),
        input.authorityNote,
        documentId,
        input.expectedRevision,
      );
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  const document = documentsWhere(database, "documents.id = ?", documentId)[0];
  if (!document) {
    return { kind: "missing" };
  }
  return { kind: "ok", document };
}

function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const tag of tags) {
    const value = tag.trim();
    if (value === "" || seen.has(value)) {
      continue;
    }
    seen.add(value);
    cleaned.push(value);
  }
  return cleaned;
}

function parseTags(value: string): string[] {
  const parsed = JSON.parse(value) as unknown;
  return Array.isArray(parsed)
    ? parsed.filter((tag): tag is string => typeof tag === "string")
    : [];
}

function latestSuccess(
  database: DatabaseSync,
  documentId: string,
): string | null {
  const current = database
    .prepare("SELECT id FROM versions WHERE document_id = ? AND current = 1")
    .get(documentId) as { id: string } | undefined;
  if (!current) {
    return null;
  }
  const reads = database
    .prepare(
      "SELECT id, status FROM text_reads WHERE version_id = ? ORDER BY created_on, rowid",
    )
    .all(current.id) as Array<{ id: string; status: TextReadStatus }>;
  let latestId: string | null = null;
  for (const read of reads) {
    if (read.status === "success") {
      latestId = read.id;
    }
  }
  if (!latestId) {
    return null;
  }
  const quotes = database
    .prepare(
      "SELECT quote FROM passages WHERE text_read_id = ? ORDER BY position",
    )
    .all(latestId) as Array<{ quote: string }>;
  if (quotes.length > 0) {
    return quotes.map((row) => row.quote).join("");
  }
  const earlier = database
    .prepare("SELECT body FROM text_reads WHERE id = ?")
    .get(latestId) as { body: string } | undefined;
  return earlier && earlier.body.length > 0 ? earlier.body : null;
}

function passagesForDraft(draft: {
  status: TextReadStatus;
  text: string;
  passages?: PassageDraft[];
}): PassageDraft[] {
  if (draft.status === "failed" || draft.status === "unsupported") {
    return [];
  }
  if (draft.passages) {
    return draft.passages;
  }
  if (draft.text.length === 0) {
    return [];
  }
  return [
    {
      text: draft.text,
      location: { kind: "range", start: 0, end: draft.text.length },
    },
  ];
}

function rowToPassage(row: {
  quote: string;
  locationKind: string;
  rangeStart: number | null;
  rangeEnd: number | null;
  page: number | null;
}): PassageDraft {
  if (row.locationKind === "page") {
    return { text: row.quote, location: { kind: "page", page: row.page ?? 0 } };
  }
  return {
    text: row.quote,
    location: {
      kind: "range",
      start: row.rangeStart ?? 0,
      end: row.rangeEnd ?? 0,
    },
  };
}

// --- Course facts and document summaries (plan Step 8) ---

// The latest successful read of a version. created_on is only a day and id is
// a random UUID, so rowid (insertion order) breaks a same-day tie.
function citablePassagesWithIds(
  database: DatabaseSync,
  versionId: string,
): { textReadId: string | null; passages: Array<PassageDraft & { passageId: string }> } {
  const read = database
    .prepare(
      `SELECT id FROM text_reads WHERE version_id = ? AND status = 'success'
       ORDER BY created_on DESC, rowid DESC LIMIT 1`,
    )
    .get(versionId) as { id: string } | undefined;
  if (!read) {
    return { textReadId: null, passages: [] };
  }
  const rows = database
    .prepare(
      `SELECT id AS passageId, quote, location_kind AS locationKind, range_start AS rangeStart,
              range_end AS rangeEnd, page
       FROM passages WHERE text_read_id = ? ORDER BY position`,
    )
    .all(read.id) as Array<{
    passageId: string;
    quote: string;
    locationKind: string;
    rangeStart: number | null;
    rangeEnd: number | null;
    page: number | null;
  }>;
  return {
    textReadId: read.id,
    passages: rows.map((row) => ({ ...rowToPassage(row), passageId: row.passageId })),
  };
}

function citablePassages(database: DatabaseSync, versionId: string): PassageDraft[] {
  return citablePassagesWithIds(database, versionId).passages.map(({ passageId: _id, ...draft }) => draft);
}

// --- Stable-ID read projection (M-06/M-08 plan Step 6) ---

type PassageRow = {
  passageId: string;
  position: number;
  quote: string;
  locationKind: string;
  rangeStart: number | null;
  rangeEnd: number | null;
  page: number | null;
};

const PASSAGE_COLUMNS = `passages.id AS passageId, passages.position AS position,
  passages.quote AS quote, passages.location_kind AS locationKind,
  passages.range_start AS rangeStart, passages.range_end AS rangeEnd,
  passages.page AS page`;

function toReadPassage(row: PassageRow): ReadPassage {
  const { text, location } = rowToPassage(row);
  return { passageId: row.passageId, position: row.position, text, location };
}

// Same selection as latestSuccess(): the current version only, and its last
// successful read by created_on, then rowid. No fallback to an older version.
function selectedReadRow(
  database: DatabaseSync,
  documentId: string,
): SelectedRead | null {
  const current = database
    .prepare("SELECT id FROM versions WHERE document_id = ? AND current = 1")
    .get(documentId) as { id: string } | undefined;
  if (!current) {
    return null;
  }
  const read = database
    .prepare(
      `SELECT id FROM text_reads WHERE version_id = ? AND status = 'success'
       ORDER BY created_on DESC, rowid DESC LIMIT 1`,
    )
    .get(current.id) as { id: string } | undefined;
  if (!read) {
    return null;
  }
  const rows = database
    .prepare(
      `SELECT ${PASSAGE_COLUMNS} FROM passages
       WHERE passages.text_read_id = ? ORDER BY passages.position`,
    )
    .all(read.id) as PassageRow[];
  return {
    documentId,
    versionId: current.id,
    textReadId: read.id,
    passages: rows.map(toReadPassage),
  };
}

function passagesForRead(
  database: DatabaseSync,
  documentId: string,
  versionId: string,
  textReadId: string,
): SelectedRead {
  const rows = database
    .prepare(
      `SELECT ${PASSAGE_COLUMNS} FROM passages
       WHERE passages.text_read_id = ? ORDER BY passages.position`,
    )
    .all(textReadId) as PassageRow[];
  return { documentId, versionId, textReadId, passages: rows.map(toReadPassage) };
}

// The named version only. A pinned text read stays on that read; otherwise
// the version's latest success. A version from another file returns null.
function versionReadRow(
  database: DatabaseSync,
  documentId: string,
  versionId: string,
  textReadId?: string,
): VersionRead | null {
  const owned = database
    .prepare("SELECT id FROM versions WHERE id = ? AND document_id = ?")
    .get(versionId, documentId) as { id: string } | undefined;
  if (!owned) return null;
  const pinned = textReadId
    ? database
        .prepare(
          `SELECT id, reason, status FROM text_reads
           WHERE id = ? AND version_id = ? AND status IN ('success', 'partial')`,
        )
        .get(textReadId, versionId) as { id: string; reason: string | null; status: "success" | "partial" } | undefined
    : undefined;
  if (textReadId) {
    return pinned
      ? { ...passagesForRead(database, documentId, versionId, pinned.id), reason: pinned.reason, status: pinned.status }
      : null;
  }
  // A later partial must not hide an earlier full success. A partial is used
  // only when this version has no successful read.
  const latest = database
    .prepare(
      `SELECT id, reason, status FROM text_reads
       WHERE version_id = ? AND status = 'success'
       ORDER BY created_on DESC, rowid DESC LIMIT 1`,
    )
    .get(versionId) as { id: string; reason: string | null; status: "success" | "partial" } | undefined;
  const chosen = latest ?? database
    .prepare(
      `SELECT id, reason, status FROM text_reads
       WHERE version_id = ? AND status = 'partial'
       ORDER BY created_on DESC, rowid DESC LIMIT 1`,
    )
    .get(versionId) as { id: string; reason: string | null; status: "success" | "partial" } | undefined;
  return chosen
    ? { ...passagesForRead(database, documentId, versionId, chosen.id), reason: chosen.reason, status: chosen.status }
    : null;
}

// The newest text read's reason, whatever its status, so the file page can
// say what stopped a read that produced no text.
function versionReadReasonRow(
  database: DatabaseSync,
  documentId: string,
  versionId: string,
): string | null {
  const row = database
    .prepare(
      `SELECT text_reads.reason FROM text_reads
       JOIN versions ON versions.id = text_reads.version_id
       WHERE text_reads.version_id = ? AND versions.document_id = ?
       ORDER BY text_reads.created_on DESC, text_reads.rowid DESC LIMIT 1`,
    )
    .get(versionId, documentId) as { reason: string | null } | undefined;
  return row?.reason ?? null;
}

// A retained successful read stays fetchable by its original reference, even
// after a newer read or version. Any broken link in the chain returns null.
function findPassageRow(
  database: DatabaseSync,
  ref: PassageRef,
): ReadPassage | null {
  const row = database
    .prepare(
      `SELECT ${PASSAGE_COLUMNS} FROM passages
       JOIN text_reads ON text_reads.id = passages.text_read_id
       JOIN versions ON versions.id = text_reads.version_id
       WHERE passages.id = ? AND text_reads.id = ? AND text_reads.status = 'success'
         AND versions.id = ? AND versions.document_id = ?`,
    )
    .get(ref.passageId, ref.textReadId, ref.versionId, ref.documentId) as
    | PassageRow
    | undefined;
  return row ? toReadPassage(row) : null;
}

// The document's current course and current version, or why knowledge
// cannot be saved for it (rule 30: unfiled files get none).
function knowledgeTarget(
  database: DatabaseSync,
  documentId: string,
  versionId: string,
): { courseId: string } | { reason: string } {
  const document = database
    .prepare("SELECT course_id AS courseId FROM documents WHERE id = ?")
    .get(documentId) as { courseId: string | null } | undefined;
  if (!document) {
    return { reason: "The document does not exist." };
  }
  if (document.courseId === null) {
    return { reason: "Unfiled files get no course facts or summaries." };
  }
  const version = database
    .prepare("SELECT current FROM versions WHERE id = ? AND document_id = ?")
    .get(versionId, documentId) as { current: number } | undefined;
  if (!version) {
    return { reason: "The version does not belong to this document." };
  }
  if (version.current !== 1) {
    return { reason: "The version is not the document's current version." };
  }
  return { courseId: document.courseId };
}

function recordBuild(
  database: DatabaseSync,
  documentId: string,
  kind: "facts" | "summary",
  courseId: string,
  versionId: string,
): void {
  database
    .prepare(
      `INSERT INTO knowledge_builds (document_id, kind, course_id, version_id)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (document_id, kind)
       DO UPDATE SET course_id = excluded.course_id, version_id = excluded.version_id`,
    )
    .run(documentId, kind, courseId, versionId);
}

function saveFactRows(
  database: DatabaseSync,
  documentId: string,
  versionId: string,
  facts: FactDraft[],
  day: string,
  expectedTextReadId?: string | null,
): KnowledgeSave {
  database.exec("BEGIN IMMEDIATE");
  try {
    const target = knowledgeTarget(database, documentId, versionId);
    if ("reason" in target) {
      database.exec("COMMIT");
      return { saved: false, reason: target.reason };
    }
    // Rule 25: every fact cites a stored passage.
    const { textReadId, passages } = citablePassagesWithIds(database, versionId);
    if (expectedTextReadId !== undefined && textReadId !== expectedTextReadId) {
      database.exec("COMMIT");
      return {
        saved: false,
        reason: "The document's extracted text changed before facts were saved.",
      };
    }
    const missing = facts.find(
      (fact) => !Number.isInteger(fact.passage) || !passages[fact.passage],
    );
    if (missing) {
      database.exec("COMMIT");
      return { saved: false, reason: `A fact cites passage ${missing.passage}, which is not stored.` };
    }
    const insert = database.prepare(
      `INSERT INTO course_facts
       (id, course_id, document_id, version_id, passage, text_read_id, passage_id, quote, subject, label, value, role, replaces,
        captured_at, origin, created_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    database.prepare("DELETE FROM course_facts WHERE document_id = ?").run(documentId);
    for (const fact of facts) {
      const cited = passages[fact.passage];
      insert.run(
        randomUUID(),
        target.courseId,
        documentId,
        versionId,
        fact.passage,
        textReadId,
        cited.passageId,
        cited.text,
        fact.subject,
        fact.label ?? "",
        fact.value,
        fact.role,
        fact.replaces ?? null,
        fact.capturedAt,
        fact.origin,
        day,
      );
    }
    recordBuild(database, documentId, "facts", target.courseId, versionId);
    database.exec("COMMIT");
    return { saved: true };
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction was already closed.
    }
    throw error;
  }
}

// Only rows written for the document's current course and current version
// are returned, so a moved document leaves its old course's view (rule 32).
const CURRENT_KNOWLEDGE = `
  JOIN documents ON documents.id = row.document_id AND documents.course_id = row.course_id
  JOIN versions ON versions.id = row.version_id AND versions.current = 1`;

// The distinct items a course already has, for the model's item menu. One row
// per subject key; the newest non-empty label wins, so a course says "HW 8"
// rather than three variants of it.
const ITEM_MENU_LIMIT = 40;

function itemLabelRows(
  database: DatabaseSync,
  courseId: string,
  limit: number,
): Array<{ key: string; label: string }> {
  const rows = database
    .prepare(
      `SELECT row.subject AS subject, row.label AS label, MAX(row.created_on) AS newest
       FROM course_facts AS row ${CURRENT_KNOWLEDGE}
       WHERE row.course_id = ? AND row.label <> ''
       GROUP BY row.subject
       ORDER BY newest DESC, row.subject
       LIMIT ?`,
    )
    .all(courseId, limit) as Array<{ subject: string; label: string; newest: string }>;
  const seen = new Set<string>();
  const items: Array<{ key: string; label: string }> = [];
  for (const row of rows) {
    // The subject carries the kind: "homework-8:deadline". The menu offers the
    // item, so the kind is dropped and the checker adds it back. One item can
    // have two kinds, so the key is deduped here.
    const key = row.subject.split(":")[0] ?? row.subject;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ key, label: row.label });
  }
  return items;
}

function factRows(database: DatabaseSync, courseId: string): StoredFact[] {
  const rows = database
    .prepare(
      `SELECT row.id, row.course_id AS courseId, row.document_id AS documentId,
              row.version_id AS versionId, row.passage, row.text_read_id AS textReadId,
              row.passage_id AS passageId, row.quote, row.subject, row.label, row.value,
              row.role, row.replaces, row.captured_at AS capturedAt, row.origin
       FROM course_facts AS row ${CURRENT_KNOWLEDGE}
       WHERE row.course_id = ?
       ORDER BY row.subject, row.id`,
    )
    .all(courseId) as Array<{
    id: string;
    courseId: string;
    documentId: string;
    versionId: string;
    passage: number;
    textReadId: string | null;
    passageId: string | null;
    quote: string;
    subject: string;
    label: string;
    value: string;
    role: PublisherRole;
    replaces: string | null;
    capturedAt: string;
    origin: "rule" | "model";
  }>;
  return rows.map((row) => ({
    id: row.id,
    courseId: row.courseId,
    subject: row.subject,
    value: row.value,
    role: row.role,
    ...(row.replaces === null ? {} : { replaces: row.replaces }),
    source: {
      documentId: row.documentId,
      versionId: row.versionId,
      passage: row.passage,
      ...(row.textReadId ? { textReadId: row.textReadId } : {}),
      ...(row.passageId ? { passageId: row.passageId } : {}),
    },
    capturedAt: row.capturedAt,
    quote: row.quote,
    label: row.label,
    origin: row.origin,
  }));
}

function saveSummaryRow(
  database: DatabaseSync,
  documentId: string,
  versionId: string,
  summary: SummaryDraft,
  day: string,
): KnowledgeSave {
  database.exec("BEGIN IMMEDIATE");
  try {
    const target = knowledgeTarget(database, documentId, versionId);
    if ("reason" in target) {
      database.exec("COMMIT");
      return { saved: false, reason: target.reason };
    }
    // Rule 28: a summary cites stored passages.
    const passages = citablePassages(database, versionId);
    if (
      summary.passages.length === 0 ||
      summary.passages.some((position) => !Number.isInteger(position) || !passages[position])
    ) {
      database.exec("COMMIT");
      return { saved: false, reason: "A summary must cite passages that are stored." };
    }
    database
      .prepare(
        `INSERT INTO document_summaries
         (document_id, course_id, version_id, summary, passages, model, created_on)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (document_id) DO UPDATE SET
           course_id = excluded.course_id, version_id = excluded.version_id,
           summary = excluded.summary, passages = excluded.passages,
           model = excluded.model, created_on = excluded.created_on`,
      )
      .run(
        documentId,
        target.courseId,
        versionId,
        summary.text,
        JSON.stringify(summary.passages),
        summary.model,
        day,
      );
    recordBuild(database, documentId, "summary", target.courseId, versionId);
    database.exec("COMMIT");
    return { saved: true };
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction was already closed.
    }
    throw error;
  }
}

function summaryRow(
  database: DatabaseSync,
  courseId: string,
  documentId: string,
): StoredSummary | null {
  const row = database
    .prepare(
      `SELECT row.document_id AS documentId, row.version_id AS versionId, row.summary,
              row.passages, row.model, row.created_on AS createdOn
       FROM document_summaries AS row ${CURRENT_KNOWLEDGE}
       WHERE row.course_id = ? AND row.document_id = ?`,
    )
    .get(courseId, documentId) as
    | {
        documentId: string;
        versionId: string;
        summary: string;
        passages: string;
        model: string;
        createdOn: string;
      }
    | undefined;
  if (!row) {
    return null;
  }
  return {
    documentId: row.documentId,
    versionId: row.versionId,
    text: row.summary,
    passages: JSON.parse(row.passages) as number[],
    model: row.model,
    createdOn: row.createdOn,
  };
}

// Documents in the course whose current version has a successful read but
// whose facts or summary were not built for that course and version. A new
// version or a course move puts a document here.
function rebuildRows(database: DatabaseSync, courseId: string): KnowledgeRebuild[] {
  const rows = database
    .prepare(
      `SELECT documents.id AS documentId, versions.id AS versionId,
              EXISTS (SELECT 1 FROM knowledge_builds AS build
                      WHERE build.document_id = documents.id AND build.kind = 'facts'
                        AND build.course_id = documents.course_id
                        AND build.version_id = versions.id) AS factsBuilt,
              EXISTS (SELECT 1 FROM knowledge_builds AS build
                      WHERE build.document_id = documents.id AND build.kind = 'summary'
                        AND build.course_id = documents.course_id
                        AND build.version_id = versions.id) AS summaryBuilt
       FROM documents
       JOIN versions ON versions.document_id = documents.id AND versions.current = 1
       WHERE documents.course_id = ?
         AND EXISTS (SELECT 1 FROM text_reads
                     WHERE text_reads.version_id = versions.id AND text_reads.status = 'success')
       ORDER BY documents.created_on, documents.id`,
    )
    .all(courseId) as Array<{
    documentId: string;
    versionId: string;
    factsBuilt: number;
    summaryBuilt: number;
  }>;
  return rows
    .filter((row) => row.factsBuilt === 0 || row.summaryBuilt === 0)
    .map((row) => ({
      documentId: row.documentId,
      versionId: row.versionId,
      facts: row.factsBuilt === 0,
      summary: row.summaryBuilt === 0,
    }));
}
