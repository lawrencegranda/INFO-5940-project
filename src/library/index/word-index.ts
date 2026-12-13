import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { SelectedRead } from "../store.ts";

// Disposable projections in the original database. Only derived bodies use NFC;
// stored quotes and locations remain authoritative and unchanged.
export const WORD_INDEX_TABLE = "word_index";
export const WORD_INDEX_STATE_TABLE = "word_index_state";
export const WORD_INDEX_DIRTY_TABLE = "word_index_dirty";
export const WORD_INDEX_REVISION = 2;
export const PASSAGE_SEPARATOR = "\n";

export type WordIndexHealth = { status: "ok" } | { status: "unavailable"; reason: string };
export type WordIndexRefresh =
  | { status: "indexed"; textReadId: string }
  | { status: "empty" }
  | { status: "unavailable"; reason: string };
export type WordIndexRebuild =
  | { status: "ok"; indexed: number; empty: number }
  | { status: "unavailable"; reason: string };
export type WordIndexWriter = {
  readonly available: boolean;
  health(documentId?: string): WordIndexHealth;
  // True when the whole index must be refilled (first fill, revision change or
  // a failed rebuild). refresh() never refills; callers choose when to rebuild.
  needsRebuild(): boolean;
  refresh(documentId: string): WordIndexRefresh;
  remove(documentId: string): void;
  clearDirtyMarker(documentId: string): void;
  rebuild(): WordIndexRebuild;
};
export type WordIndexMatch = {
  documentId: string;
  versionId: string;
  textReadId: string;
  passageId: string;
  // Unicode code-point offset in the NFC-normalized derived passage body.
  firstMatch: number;
};
export type WordIndexSearch =
  | { status: "ok"; matches: WordIndexMatch[] }
  | { status: "unavailable"; reason: string };
export type WordIndexReader = {
  match(courseId: string, words: string[], mode?: "all" | "any"): WordIndexSearch;
};

const unavailable = (): { status: "unavailable"; reason: string } => ({
  status: "unavailable", reason: "The word index is unavailable or needs a retry.",
});
type DocumentMatch = Pick<WordIndexMatch, "documentId" | "versionId" | "textReadId">;

export function openWordIndex(
  database: DatabaseSync,
  selectedRead: (documentId: string) => SelectedRead | null,
): { writer: WordIndexWriter; reader: WordIndexReader } {
  let schemaReady = false;
  // Set while a whole-index rebuild has not completed in this process, even if
  // the durable incomplete marker could not be written.
  let rebuildFailed = false;
  // Documents whose entry is known to be out of date in this process. Only
  // their current course reports unavailable; other courses keep searching.
  const dirtyInMemory = new Set<string>();
  const exists = (table: string): boolean => database
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) !== undefined;

  function initialize(): boolean {
    try {
      const documentProjectionExisted = exists(WORD_INDEX_TABLE);
      // A confirmed missing schema invalidates prior readiness immediately,
      // even if a later lookup or recreation fails before marking incomplete.
      if (!documentProjectionExisted) schemaReady = false;
      if (!exists(WORD_INDEX_STATE_TABLE)) {
        schemaReady = false;
        database.exec(`CREATE TABLE ${WORD_INDEX_STATE_TABLE} (
          singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
          revision INTEGER NOT NULL, complete INTEGER NOT NULL)`);
      }
      if (!exists(WORD_INDEX_DIRTY_TABLE)) {
        schemaReady = false;
        database.exec(`CREATE TABLE ${WORD_INDEX_DIRTY_TABLE} (document_id TEXT PRIMARY KEY)`);
      }
      if (!database.prepare(`SELECT 1 FROM ${WORD_INDEX_STATE_TABLE} WHERE singleton = 1`).get()) {
        schemaReady = false;
        database.prepare(`INSERT INTO ${WORD_INDEX_STATE_TABLE}
          (singleton, revision, complete) VALUES (1, ?, 0)`).run(WORD_INDEX_REVISION);
      }
      // Table existence does not prove successful population or current revision.
      if (!documentProjectionExisted) {
        database.exec(`UPDATE ${WORD_INDEX_STATE_TABLE} SET complete = 0 WHERE singleton = 1`);
        database.exec(`CREATE VIRTUAL TABLE ${WORD_INDEX_TABLE} USING fts5(
          body, document_id UNINDEXED, version_id UNINDEXED, text_read_id UNINDEXED,
          tokenize = 'unicode61 remove_diacritics 2')`);
      }
      schemaReady = true;
      return true;
    } catch {
      // An inconclusive lookup failure does not revoke a previously verified
      // schema. The failed document remains dirty; other courses can recover
      // on their next read without needing another write to initialize them.
      return false;
    }
  }

  function completed(): boolean {
    const state = database.prepare(`SELECT revision, complete FROM ${WORD_INDEX_STATE_TABLE}
      WHERE singleton = 1`).get() as { revision: number; complete: number } | undefined;
    return state?.revision === WORD_INDEX_REVISION && state.complete === 1;
  }

  function health(documentId?: string): WordIndexHealth {
    try {
      if (!schemaReady || rebuildFailed || !completed()) return unavailable();
      if (documentId === undefined) {
        if (dirtyInMemory.size || database.prepare(`SELECT 1 FROM ${WORD_INDEX_DIRTY_TABLE} LIMIT 1`).get()) {
          return unavailable();
        }
      } else if (dirtyInMemory.has(documentId) || database
        .prepare(`SELECT 1 FROM ${WORD_INDEX_DIRTY_TABLE} WHERE document_id = ?`).get(documentId)) {
        return unavailable();
      }
      return { status: "ok" };
    } catch { return unavailable(); }
  }

  function inTransaction<T>(work: () => T): T {
    database.exec("BEGIN");
    try {
      const result = work();
      database.exec("COMMIT");
      return result;
    } catch (error) {
      try { database.exec("ROLLBACK"); } catch { /* Keep the original failure. */ }
      throw error;
    }
  }

  function writeDocument(documentId: string): WordIndexRefresh {
    database.prepare(`DELETE FROM ${WORD_INDEX_TABLE} WHERE document_id = ?`).run(documentId);
    const read = selectedRead(documentId);
    const body = read ? indexBody(read) : "";
    if (!read || !body.trim()) return { status: "empty" };
    database.prepare(`INSERT INTO ${WORD_INDEX_TABLE}
      (body, document_id, version_id, text_read_id) VALUES (?, ?, ?, ?)`)
      .run(body, read.documentId, read.versionId, read.textReadId);
    return { status: "indexed", textReadId: read.textReadId };
  }

  const writer: WordIndexWriter = {
    get available() { return health().status === "ok"; },
    health,
    needsRebuild() {
      try {
        if (!initialize()) return false; // FTS5 is missing: a rebuild cannot help.
        return rebuildFailed || !completed();
      } catch { return true; }
    },
    clearDirtyMarker(documentId) {
      dirtyInMemory.delete(documentId);
    },
    // Clears a removed document without recreating dirty tracking when the index
    // is incomplete.
    remove(documentId) {
      writer.clearDirtyMarker(documentId);
      try {
        if (exists(WORD_INDEX_DIRTY_TABLE)) {
          database.prepare(`DELETE FROM ${WORD_INDEX_DIRTY_TABLE} WHERE document_id = ?`).run(documentId);
        }
        if (exists(WORD_INDEX_TABLE)) {
          database.prepare(`DELETE FROM ${WORD_INDEX_TABLE} WHERE document_id = ?`).run(documentId);
        }
      } catch {
        // In-memory marker cleared; durable cleanup happens on next sweep/rebuild.
      }
    },
    // Replaces one document's entry. It never refills the whole index, so a
    // save or merge does one document's work at most. On failure the document
    // is marked dirty: only its course reports unavailable until a later
    // refresh, a rebuild or the startup check repairs it.
    refresh(documentId) {
      const isMissingDocument = () =>
        exists("documents") &&
        !database.prepare("SELECT 1 FROM documents WHERE id = ?").get(documentId);
      const markDirtyIfPresent = () => {
        if (!exists("documents")) {
          database.prepare(`INSERT OR IGNORE INTO ${WORD_INDEX_DIRTY_TABLE} (document_id) VALUES (?)`).run(documentId);
          return true;
        }
        const info = database
          .prepare(`INSERT OR IGNORE INTO ${WORD_INDEX_DIRTY_TABLE} (document_id) SELECT id FROM documents WHERE id = ?`)
          .run(documentId);
        return Number(info.changes) > 0 || !isMissingDocument();
      };
      dirtyInMemory.add(documentId);
      try {
        if (!initialize()) return unavailable();
        if (!markDirtyIfPresent()) {
          writer.remove(documentId);
          return { status: "empty" };
        }
        if (rebuildFailed || !completed()) return unavailable();
        const result = inTransaction((): WordIndexRefresh | null => {
          if (isMissingDocument()) return null;
          const refreshed = writeDocument(documentId);
          database.prepare(`DELETE FROM ${WORD_INDEX_DIRTY_TABLE} WHERE document_id = ?`).run(documentId);
          return refreshed;
        });
        if (result === null) {
          writer.remove(documentId);
          return { status: "empty" };
        }
        dirtyInMemory.delete(documentId);
        return result;
      } catch {
        // The in-memory mark keeps this course unavailable now. If the durable
        // mark also fails, the startup check still finds the out-of-date entry
        // by comparing it with the selected read.
        try {
          if (!markDirtyIfPresent()) writer.remove(documentId);
        } catch { /* Covered by the in-memory mark and the startup check. */ }
        return unavailable();
      }
    },
    rebuild() {
      // Keep local reads unavailable even if persisting the incomplete marker
      // itself fails. Only a successful complete replacement clears this flag.
      rebuildFailed = true;
      try {
        if (!initialize()) return unavailable();
        // Persist incomplete state before the replacement transaction.
        database.exec(`UPDATE ${WORD_INDEX_STATE_TABLE} SET complete = 0 WHERE singleton = 1`);
        const result = inTransaction(() => {
          database.exec(`DELETE FROM ${WORD_INDEX_TABLE}`);
          const documents = database.prepare("SELECT id FROM documents ORDER BY id").all() as Array<{ id: string }>;
          let indexed = 0;
          let empty = 0;
          for (const document of documents) {
            if (writeDocument(document.id).status === "indexed") indexed += 1;
            else empty += 1;
          }
          database.exec(`DELETE FROM ${WORD_INDEX_DIRTY_TABLE}`);
          database.prepare(`UPDATE ${WORD_INDEX_STATE_TABLE} SET revision = ?, complete = 1 WHERE singleton = 1`)
            .run(WORD_INDEX_REVISION);
          return { status: "ok" as const, indexed, empty };
        });
        dirtyInMemory.clear();
        rebuildFailed = false;
        return result;
      } catch { return unavailable(); }
    },
  };

  // Use FTS highlight spans on the document projection. A quoted literal can
  // tokenize to a phrase spanning two passages, so per-passage MATCH alone is
  // insufficient. No JavaScript approximation of unicode61 folding is used.
  function representative(
    match: DocumentMatch,
    current: SelectedRead,
    query: { terms: string[]; expression: string; partial: boolean },
  ) {
    const document = database.prepare(`SELECT body FROM ${WORD_INDEX_TABLE}
      WHERE ${WORD_INDEX_TABLE} MATCH ? AND document_id = ? AND version_id = ? AND text_read_id = ?`)
      .get(query.expression, match.documentId, match.versionId, match.textReadId) as
      { body: string } | undefined;
    if (!document || document.body !== indexBody(current)) return null;
    const projection = current.passages.map((passage) => ({
      passageId: passage.passageId, position: passage.position,
      body: passage.text.normalize("NFC"),
    }));

    let cursor = 0;
    const ranges = projection.map((passage) => {
      const start = cursor;
      cursor += Array.from(passage.body).length;
      const end = cursor;
      cursor += Array.from(PASSAGE_SEPARATOR).length;
      return { ...passage, start, end };
    });
    const candidates = new Map<string, { passageId: string; position: number; count: number; firstMatch: number }>();
    let open: string;
    let close: string;
    do { open = `<fts-${randomUUID()}>`; } while (document.body.includes(open));
    do { close = `</fts-${randomUUID()}>`; } while (document.body.includes(close));
    // Match the same stable identity chain as the body lookup. A numeric
    // bound rowid can be ignored by MATCH in the supported SQLite runtime.
    const highlight = database.prepare(`SELECT highlight(${WORD_INDEX_TABLE}, 0, ?, ?) AS marked
      FROM ${WORD_INDEX_TABLE} WHERE ${WORD_INDEX_TABLE} MATCH ?
      AND document_id = ? AND version_id = ? AND text_read_id = ?`);
    let matchedTerms = 0;
    for (const term of query.terms) {
      const marked = (highlight.get(open, close, term, match.documentId, match.versionId, match.textReadId) as
        { marked: string } | undefined)?.marked;
      if (marked === undefined) {
        // The body has already passed the exact check above. A partial
        // match can legitimately have no highlight for this word.
        if (query.partial) continue;
        return null;
      }
      matchedTerms += 1; // Once per query word across the entire document.
      const positions = new Map<string, number>();
      let at = 0;
      let offset = 0;
      while (true) {
        const begin = marked.indexOf(open, at);
        if (begin < 0) break;
        offset += Array.from(marked.slice(at, begin)).length;
        const finish = marked.indexOf(close, begin + open.length);
        if (finish < 0) return null;
        const end = offset + Array.from(marked.slice(begin + open.length, finish)).length;
        for (const passage of ranges) {
          if (offset < passage.end && end > passage.start) {
            const local = Math.max(0, offset - passage.start);
            positions.set(passage.passageId, Math.min(positions.get(passage.passageId) ?? Infinity, local));
          }
        }
        offset = end;
        at = finish + close.length;
      }
      for (const passage of ranges) {
        const firstMatch = positions.get(passage.passageId);
        if (firstMatch === undefined) continue;
        const existing = candidates.get(passage.passageId);
        if (existing) {
          existing.count += 1;
          existing.firstMatch = Math.min(existing.firstMatch, firstMatch);
        } else candidates.set(passage.passageId, {
          passageId: passage.passageId, position: passage.position, count: 1, firstMatch,
        });
      }
    }
    const best = [...candidates.values()].sort((a, b) => b.count - a.count || a.position - b.position)[0];
    return best ? { passageId: best.passageId, firstMatch: best.firstMatch, matchedTerms } : null;
  }

  const reader: WordIndexReader = {
    match(courseId, words, mode = "all") {
      try {
        if (!schemaReady || rebuildFailed || !completed()) return unavailable();
        // A dirty document must not become a false empty result. Other courses
        // remain usable while this document waits for recovery.
        const dirty = database.prepare(`SELECT 1 FROM ${WORD_INDEX_DIRTY_TABLE}
          JOIN documents ON documents.id = ${WORD_INDEX_DIRTY_TABLE}.document_id
          WHERE documents.course_id = ? LIMIT 1`).get(courseId);
        if (dirty) return unavailable();
        for (const id of dirtyInMemory) {
          if (database.prepare("SELECT 1 FROM documents WHERE id = ? AND course_id = ?").get(id, courseId)) {
            return unavailable();
          }
        }
        if (!Array.isArray(words) || words.some((word) => typeof word !== "string")) return unavailable();
        if (!words.length) return { status: "ok", matches: [] };
        const terms = words.map((word) => `"${word.normalize("NFC").replaceAll('"', '""')}"`);
        const partial = mode === "any";
        const query = { terms, expression: terms.join(partial ? " OR " : " "), partial };
        const matches = database.prepare(`SELECT ${WORD_INDEX_TABLE}.document_id AS documentId,
            ${WORD_INDEX_TABLE}.version_id AS versionId, ${WORD_INDEX_TABLE}.text_read_id AS textReadId
          FROM ${WORD_INDEX_TABLE} JOIN documents ON documents.id = ${WORD_INDEX_TABLE}.document_id
          WHERE ${WORD_INDEX_TABLE} MATCH ? AND documents.course_id = ?
          ORDER BY ${WORD_INDEX_TABLE}.rank, ${WORD_INDEX_TABLE}.document_id`)
          .all(query.expression, courseId) as DocumentMatch[];
        // Keep SQL's rank and document-ID order within each coverage group.
        // All full matches land in one group, preserving their original order.
        const byCoverage: WordIndexMatch[][] = [];
        for (const match of matches) {
          const current = selectedRead(match.documentId);
          if (!current || current.versionId !== match.versionId || current.textReadId !== match.textReadId) {
            continue; // A stale document row is never upgraded to current evidence.
          }
          const passage = representative(match, current, query);
          if (!passage) {
            // The entry names the selected read but its text disagrees. Keep
            // the query read-only: mark the document out of date in memory so
            // only this course is unavailable until a refresh or rebuild.
            dirtyInMemory.add(match.documentId);
            return unavailable();
          }
          const { matchedTerms, ...location } = passage;
          (byCoverage[matchedTerms] ??= []).push({ ...match, ...location });
        }
        return { status: "ok", matches: byCoverage.reverse().flat() };
      } catch {
        // A failed read (for example a busy database) answers this query only.
        // It leaves no state behind, so the next query tries again.
        return unavailable();
      }
    },
  };

  // A failed fill/revision migration is retried on reopen, at most twice.
  // Once complete, startup only reads IDs to detect a crash between a committed
  // source read/version and its index hook. Clean indexes receive no writes.
  // A document whose check or repair fails stays dirty; other documents and
  // courses are not affected.
  if (initialize()) {
    try {
      if (!completed()) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (writer.rebuild().status === "ok") break;
        }
      } else {
        const retry = new Set((database.prepare(`SELECT document_id AS documentId FROM ${WORD_INDEX_DIRTY_TABLE}`)
          .all() as Array<{ documentId: string }>).map((row) => row.documentId));
        const documents = database.prepare(`SELECT id FROM documents
          UNION SELECT document_id AS id FROM ${WORD_INDEX_TABLE}`).all() as Array<{ id: string }>;
        for (const { id } of documents) {
          try {
            const current = selectedRead(id);
            const rows = database.prepare(`SELECT version_id AS versionId, text_read_id AS textReadId
              FROM ${WORD_INDEX_TABLE} WHERE document_id = ?`).all(id) as DocumentMatch[];
            const hasText = current?.passages.some((passage) => passage.text.trim());
            if (hasText && current) {
              if (rows.length !== 1 || rows[0].versionId !== current.versionId || rows[0].textReadId !== current.textReadId) {
                retry.add(id);
              }
            } else if (rows.length) retry.add(id);
          } catch { retry.add(id); }
        }
        for (const documentId of retry) {
          for (let attempt = 0; attempt < 2; attempt += 1) {
            if (writer.refresh(documentId).status !== "unavailable") break;
          }
        }
      }
    } catch {
      // Listing documents or the dirty table failed: nothing is known about
      // the index, so treat it as needing a full refill.
      rebuildFailed = true;
      try { database.exec(`UPDATE ${WORD_INDEX_STATE_TABLE} SET complete = 0 WHERE singleton = 1`); }
      catch { /* rebuildFailed keeps this process unavailable. */ }
    }
  }

  return { writer, reader };
}

export function indexBody(read: SelectedRead): string {
  return read.passages.map((passage) => passage.text.normalize("NFC")).join(PASSAGE_SEPARATOR);
}
