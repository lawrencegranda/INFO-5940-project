import type { DatabaseSync } from "node:sqlite";
import type { SelectedRead } from "../store.ts";

// The word index (M-06 plan Step 7, Section 4.2): an FTS5 table in the same
// library.sqlite. It is derived, disposable data. Original bytes and the
// stored passages stay the source of truth, and the index never stores a
// course: callers read the document's current course when they query.
//
// One row per document, built from the current version's latest successful
// read (store.selectedRead). Passages are joined in order with a separator so
// a word never runs across two passages.

export const WORD_INDEX_TABLE = "word_index";
export const PASSAGE_SEPARATOR = "\n";

export type WordIndexRefresh =
  | { status: "indexed"; textReadId: string }
  | { status: "empty" }
  | { status: "unavailable"; reason: string };

export type WordIndexRebuild =
  | { status: "ok"; indexed: number; empty: number }
  | { status: "unavailable"; reason: string };

export type WordIndexWriter = {
  readonly available: boolean;
  refresh(documentId: string): WordIndexRefresh;
  rebuild(): WordIndexRebuild;
};

// Creates the table when FTS5 is available. A missing FTS5 module does not
// stop the library from opening: the writer reports `unavailable` instead.
export function openWordIndex(
  database: DatabaseSync,
  selectedRead: (documentId: string) => SelectedRead | null,
): WordIndexWriter {
  let unavailable: string | null = null;
  try {
    database.exec(
      `CREATE VIRTUAL TABLE IF NOT EXISTS ${WORD_INDEX_TABLE} USING fts5(
         body,
         document_id UNINDEXED,
         version_id UNINDEXED,
         text_read_id UNINDEXED,
         tokenize = 'unicode61 remove_diacritics 2'
       )`,
    );
  } catch (error) {
    unavailable = `The word index could not be created: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }

  function writeDocument(documentId: string): WordIndexRefresh {
    database
      .prepare(`DELETE FROM ${WORD_INDEX_TABLE} WHERE document_id = ?`)
      .run(documentId);
    const read = selectedRead(documentId);
    const body = read ? indexBody(read) : "";
    if (!read || body.trim().length === 0) {
      return { status: "empty" };
    }
    database
      .prepare(
        `INSERT INTO ${WORD_INDEX_TABLE} (body, document_id, version_id, text_read_id)
         VALUES (?, ?, ?, ?)`,
      )
      .run(body, read.documentId, read.versionId, read.textReadId);
    return { status: "indexed", textReadId: read.textReadId };
  }

  function inTransaction<T>(work: () => T): T {
    database.exec("BEGIN");
    try {
      const result = work();
      database.exec("COMMIT");
      return result;
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    available: unavailable === null,
    // Replaces the document's entry with its current selected read, or removes
    // it when there is none (new version not read yet, merged away, deleted).
    refresh(documentId) {
      if (unavailable !== null) {
        return { status: "unavailable", reason: unavailable };
      }
      return inTransaction(() => writeDocument(documentId));
    },
    // Drops every entry and indexes each existing document again.
    rebuild() {
      if (unavailable !== null) {
        return { status: "unavailable", reason: unavailable };
      }
      return inTransaction(() => {
        database.exec(`DELETE FROM ${WORD_INDEX_TABLE}`);
        const documents = database
          .prepare("SELECT id FROM documents ORDER BY id")
          .all() as Array<{ id: string }>;
        let indexed = 0;
        let empty = 0;
        for (const document of documents) {
          if (writeDocument(document.id).status === "indexed") {
            indexed += 1;
          } else {
            empty += 1;
          }
        }
        return { status: "ok" as const, indexed, empty };
      });
    },
  };
}

export function indexBody(read: SelectedRead): string {
  return read.passages.map((passage) => passage.text).join(PASSAGE_SEPARATOR);
}
