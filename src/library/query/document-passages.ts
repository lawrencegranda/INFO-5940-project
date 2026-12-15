// Passages of one saved file (Ask harness). Read-only. The references are the
// same ones fetchPassages accepts. A file in another course is not found.

import type { LibraryStore } from "../store.ts";
import { FETCH_MAX_REFS, type FetchResult } from "./contracts.ts";
import { fetchPassages } from "./word-search.ts";

export type DocumentPassages =
  | { found: false }
  | {
      found: true;
      value: {
        documentId: string;
        versionId: string | null;
        textReadId: string | null;
        totalPassages: number;
        offset: number;
        nextOffset: number | null;
      } & FetchResult;
    };

export function readDocumentPassages(
  store: LibraryStore,
  courseId: string,
  documentId: string,
  options: { offset?: number; limit?: number; versionId?: string; textReadId?: string } = {},
): DocumentPassages {
  const document = store.getDocument(documentId);
  if (!document || document.courseId !== courseId) return { found: false };
  // No version means the current one, which Ask already uses. A version, or a
  // pinned text read, stays on that copy so an older file is not shown with
  // the latest text and a page turn cannot change reads mid-way.
  const read = options.versionId
    ? store.versionRead(documentId, options.versionId, options.textReadId)
    : options.textReadId && document.currentVersionId
      ? store.versionRead(documentId, document.currentVersionId, options.textReadId)
      : store.selectedRead(documentId);
  const offset =
    typeof options.offset === "number" &&
    Number.isSafeInteger(options.offset) &&
    options.offset >= 0
      ? options.offset
      : 0;
  const limit =
    typeof options.limit === "number" &&
    Number.isSafeInteger(options.limit) &&
    options.limit >= 1
      ? Math.min(FETCH_MAX_REFS, options.limit)
      : FETCH_MAX_REFS;
  if (!read) {
    return {
      found: true,
      value: {
        documentId,
        versionId: options.versionId ?? document.currentVersionId,
        textReadId: null,
        totalPassages: 0,
        offset,
        nextOffset: null,
        items: [],
        missing: [],
      },
    };
  }
  const totalPassages = read.passages.length;
  const slice = read.passages.slice(offset, offset + limit);
  const fetched = fetchPassages(store, {
    courseId,
    refs: slice.map((passage) => ({
      courseId,
      documentId,
      versionId: read.versionId,
      textReadId: read.textReadId,
      passageId: passage.passageId,
    })),
  });
  const end = offset + slice.length;
  return {
    found: true,
    value: {
      documentId,
      versionId: read.versionId,
      textReadId: read.textReadId,
      totalPassages,
      offset,
      nextOffset: end < totalPassages ? end : null,
      ...fetched,
    },
  };
}
