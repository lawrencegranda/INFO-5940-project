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

export type WordIndexMatch = {
  documentId: string;
  versionId: string;
  textReadId: string;
};

export type WordIndexSearch =
  | { status: "ok"; matches: WordIndexMatch[] }
  | { status: "unavailable"; reason: string };

// Read-only. Takes already-normalized words, never a raw MATCH expression.
export type WordIndexReader = {
  match(courseId: string, words: string[]): WordIndexSearch;
};

// Creates the table when FTS5 is available. A missing FTS5 module does not
// stop the library from opening: the writer and reader report `unavailable`.
export function openWordIndex(
  database: DatabaseSync,
  selectedRead: (documentId: string) => SelectedRead | null,
): { writer: WordIndexWriter; reader: WordIndexReader } {
  let unavailable: string | null = null;
  const existed =
    database
      .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(WORD_INDEX_TABLE) !== undefined;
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

  const reader: WordIndexReader = {
    // Every word must appear in the document's indexed read (implicit AND).
    // Each word is a quoted FTS5 string, so operators such as OR, NOT, NEAR,
    // * or ^ in user input stay literal. Membership comes from the documents
    // table at query time. Best match first, then document ID.
    match(courseId, words) {
      if (unavailable !== null) {
        return { status: "unavailable", reason: unavailable };
      }
      if (words.length === 0) {
        return { status: "ok", matches: [] };
      }
      const expression = words
        .map((word) => `"${word.replaceAll('"', '""')}"`)
        .join(" ");
      const matches = database
        .prepare(
          `SELECT ${WORD_INDEX_TABLE}.document_id AS documentId,
                  ${WORD_INDEX_TABLE}.version_id AS versionId,
                  ${WORD_INDEX_TABLE}.text_read_id AS textReadId
           FROM ${WORD_INDEX_TABLE}
           JOIN documents ON documents.id = ${WORD_INDEX_TABLE}.document_id
           WHERE ${WORD_INDEX_TABLE} MATCH ? AND documents.course_id = ?
           ORDER BY ${WORD_INDEX_TABLE}.rank, ${WORD_INDEX_TABLE}.document_id`,
        )
        .all(expression, courseId) as WordIndexMatch[];
      return { status: "ok", matches };
    },
  };

  const writer: WordIndexWriter = {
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

  // A library saved before the index existed gets its entries once, when the
  // table is first created. Later opens do no index work.
  if (!existed && unavailable === null) {
    writer.rebuild();
  }

  return { writer, reader };
}

export function indexBody(read: SelectedRead): string {
  return read.passages.map((passage) => passage.text).join(PASSAGE_SEPARATOR);
}
