// Passages of one saved file (Ask harness). Read-only. The references are the
// same ones fetchPassages accepts. A file in another course is not found.

import type { LibraryStore, ReadPassage, SelectedRead } from "../store.ts";
import { FETCH_MAX_REFS, QUOTE_MAX_CODE_POINTS, type FetchResult } from "./contracts.ts";
import { fetchPassages } from "./word-search.ts";

export type DocumentPassages =
  | { found: false }
  | {
      found: true;
      value: {
        documentId: string;
        versionId: string | null;
        textReadId: string | null;
        reason: string | null;
        totalPassages: number;
        offset: number;
        nextOffset: number | null;
      } & FetchResult;
    };

// A partial read is not citable, so Ask's passage fetch will not return it.
// The file page still shows the words that were laid out.
function quotePartial(read: SelectedRead, courseId: string, slice: ReadPassage[]): FetchResult {
  return {
    items: slice.map((passage) => {
      const chars = Array.from(passage.text);
      const end = Math.min(chars.length, QUOTE_MAX_CODE_POINTS);
      return {
        ref: {
          courseId,
          documentId: read.documentId,
          versionId: read.versionId,
          textReadId: read.textReadId,
          passageId: passage.passageId,
        },
        quote: chars.slice(0, end).join(""),
        location: passage.location,
        complete: end === chars.length,
        returnedRange: { start: 0, end },
        totalCharacters: chars.length,
      };
    }),
    missing: [],
  };
}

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
  let read: SelectedRead | null;
  let reason: string | null = null;
  let partial = false;
  if (options.versionId || (options.textReadId && document.currentVersionId)) {
    const version = store.versionRead(
      documentId,
      options.versionId ?? document.currentVersionId!,
      options.textReadId,
    );
    read = version;
    reason = version?.reason ?? null;
    partial = version?.status === "partial";
  } else {
    read = store.selectedRead(documentId);
  }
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
    const versionId = options.versionId ?? document.currentVersionId;
    return {
      found: true,
      value: {
        documentId,
        versionId,
        textReadId: null,
        // A failed read leaves no passages, so the file page asks the read
        // itself why there is nothing to show.
        reason: versionId ? store.versionReadReason(documentId, versionId) : null,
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
  const fetched = partial
    ? quotePartial(read, courseId, slice)
    : fetchPassages(store, {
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
      reason,
      totalPassages,
      offset,
      nextOffset: end < totalPassages ? end : null,
      ...fetched,
    },
  };
}
