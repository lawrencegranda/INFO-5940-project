import type {
  MemoryRow,
  SameDocumentDecision,
  SemanticScore,
  TextReadStatus,
  Thresholds,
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
  const samePlace = rows.find((row) => row.placeKey === incoming.placeKey);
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

export function decideSameDocument(input: {
  sameCourse: boolean;
  overlap: number;
  semantic: SemanticScore;
  thresholds: Thresholds;
}): SameDocumentDecision {
  if (input.thresholds.literal === null || input.thresholds.semantic === null) {
    return { kind: "not-measured" };
  }
  if (!input.sameCourse) {
    return { kind: "separate" };
  }
  if (input.overlap < input.thresholds.literal) {
    return { kind: "separate" };
  }
  if (input.semantic.kind !== "score") {
    return { kind: "flag" };
  }
  if (input.semantic.value >= input.thresholds.semantic) {
    return { kind: "merge" };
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
