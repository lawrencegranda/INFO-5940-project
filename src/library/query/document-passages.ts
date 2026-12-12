// Passages of one saved file (Ask harness). Read-only. The references are the
// same ones fetchPassages accepts. A file in another course is not found.

import type { LibraryStore } from "../store.ts";
import { fetchPassages } from "./word-search.ts";
import type { FetchResult } from "./contracts.ts";

export type DocumentPassages =
  | { found: false }
  | {
      found: true;
      value: {
        documentId: string;
        versionId: string | null;
        textReadId: string | null;
      } & FetchResult;
    };

export function readDocumentPassages(
  store: LibraryStore,
  courseId: string,
  documentId: string,
): DocumentPassages {
  const document = store.getDocument(documentId);
  if (!document || document.courseId !== courseId) return { found: false };
  const read = store.selectedRead(documentId);
  if (!read) {
    return {
      found: true,
      value: {
        documentId,
        versionId: document.currentVersionId,
        textReadId: null,
        items: [],
        missing: [],
      },
    };
  }
  const fetched = fetchPassages(store, {
    courseId,
    refs: read.passages.map((passage) => ({
      courseId,
      documentId,
      versionId: read.versionId,
      textReadId: read.textReadId,
      passageId: passage.passageId,
    })),
  });
  return {
    found: true,
    value: {
      documentId,
      versionId: read.versionId,
      textReadId: read.textReadId,
      ...fetched,
    },
  };
}
