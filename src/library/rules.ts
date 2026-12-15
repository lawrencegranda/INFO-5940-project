import type {
  MemoryRow,
  SameDocumentDecision,
  TextReadStatus,
} from "./domain.ts";

export type IncomingSave = {
  hash: string;
  placeKey: string;
  day: string;
  versionId: string;
  documentId: string;
};

export type SaveClassification =
  | { kind: "same-bytes"; documentId: string; versionId: string }
  | { kind: "new-version"; documentId: string }
  | { kind: "new-document" };

// New Canvas captures use one URL per download endpoint. A file saved by
// an older extension can still have presentation parameters in its address.
// Match only the same download path, never the corresponding HTML preview.
function legacyCanvasDownloadKey(key: string): string | undefined {
  return /^(web:https?:\/\/[^/?#]+\/(?:courses\/\d+\/)?files\/\d+\/download)\?download_frd=1$/.exec(key)?.[1];
}

export function classifySave(
  rows: MemoryRow[],
  incoming: IncomingSave,
): SaveClassification {
  const sameBytes = rows.find((row) => row.hash === incoming.hash);
  if (sameBytes) {
    return {
      kind: "same-bytes",
      documentId: sameBytes.documentId,
      versionId: sameBytes.versionId,
    };
  }
  const legacyKey = legacyCanvasDownloadKey(incoming.placeKey);
  const samePlace = rows.find((row) => row.placeKey === incoming.placeKey)
    ?? (legacyKey ? rows.find((row) => row.placeKey.split('?', 1)[0] === legacyKey) : undefined);
  if (samePlace) {
    return { kind: "new-version", documentId: samePlace.documentId };
  }
  return { kind: "new-document" };
}

export function applySave(
  rows: MemoryRow[],
  incoming: IncomingSave,
): MemoryRow[] {
  const decision = classifySave(rows, incoming);
  if (decision.kind === "same-bytes") {
    return rows.map((row) => {
      if (row.documentId !== decision.documentId) {
        return row;
      }
      if (row.versionId !== decision.versionId) {
        return { ...row, current: false };
      }
      return { ...row, lastConfirmed: incoming.day, current: true };
    });
  }
  const documentId =
    decision.kind === "new-version" ? decision.documentId : incoming.documentId;
  const next = rows.map((row) =>
    row.documentId === documentId ? { ...row, current: false } : row,
  );
  next.push({
    hash: incoming.hash,
    placeKey: incoming.placeKey,
    documentId,
    versionId: incoming.versionId,
    firstSaved: incoming.day,
    lastConfirmed: incoming.day,
    current: true,
  });
  return next;
}

export function latestSearchableText(
  reads: Array<{ status: TextReadStatus; text: string }>,
): string | null {
  let latest: string | null = null;
  for (const read of reads) {
    if (read.status === "success") {
      latest = read.text;
    }
  }
  return latest;
}

export function visibleInCourse(
  documentCourseId: string | null,
  requestedCourseId: string,
): boolean {
  return documentCourseId !== null && documentCourseId === requestedCourseId;
}

// Word overlap at or above REVIEW_AT keeps two saves in one course separate
// with a review flag. Nothing is merged on word overlap for now (review on PR
// 45): a short page inside a long syllabus scores 1.0, and two homeworks from
// one template score above a real revised syllabus. Automatic merging can
// return together with a split action.
export const REVIEW_AT = 0.7;

export function decideSameDocument(input: {
  sameCourse: boolean;
  overlap: number;
}): SameDocumentDecision {
  if (!input.sameCourse) {
    return { kind: "separate" };
  }
  if (input.overlap >= REVIEW_AT) {
    return { kind: "flag" };
  }
  return { kind: "separate" };
}

export function literalOverlap(leftText: string, rightText: string): number {
  const left = wordSet(leftText);
  const right = wordSet(rightText);
  if (left.size === 0 || right.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const word of left) {
    if (right.has(word)) {
      shared += 1;
    }
  }
  return shared / Math.min(left.size, right.size);
}

export function recordAttempt(
  attempts: number,
  ok: boolean,
): { attempts: number; status: "pending" | "succeeded" | "failed" } {
  const next = attempts + 1;
  if (ok) {
    return { attempts: next, status: "succeeded" };
  }
  if (next >= 2) {
    return { attempts: next, status: "failed" };
  }
  return { attempts: next, status: "pending" };
}

function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
}
