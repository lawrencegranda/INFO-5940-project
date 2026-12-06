export type Course = {
  id: string;
  title: string;
};

export type WebPlace = {
  kind: "web";
  address: string;
};

export type LocalPlace = {
  kind: "local";
  importIdentity: string;
  displayName: string;
};

export type SourcePlace = WebPlace | LocalPlace;

export type TextReadStatus = "success" | "failed" | "partial" | "unsupported";

export type PassageLocation =
  | { kind: "range"; start: number; end: number }
  | { kind: "page"; page: number };

export type PassageDraft = {
  text: string;
  location: PassageLocation;
};

export type DocumentMetadata = {
  title: string;
  folder: string;
  tags: string[];
  authorityNote: string;
  course: Course | null;
  expectedRevision: number;
};

export type SemanticScore =
  | { kind: "missing" }
  | { kind: "unconfident" }
  | { kind: "score"; value: number };

export type Thresholds = {
  literal: number | null;
  semantic: number | null;
};

export const UNMEASURED_THRESHOLDS: Thresholds = {
  literal: null,
  semantic: null,
};

export type SameDocumentDecision =
  | { kind: "separate" }
  | { kind: "merge" }
  | { kind: "flag" }
  | { kind: "not-measured" };

export type SaveInput = {
  place: SourcePlace;
  bytes: Uint8Array;
  course: Course | null;
  failureReason: string | null;
  day: string;
};

export type SaveResult =
  | {
      stored: true;
      documentId: string;
      versionId: string;
      firstSaved: string;
      lastConfirmed: string;
      jobId: string | null;
    }
  | {
      stored: false;
      reason: string;
    };

export type MemoryRow = {
  hash: string;
  placeKey: string;
  documentId: string;
  versionId: string;
  firstSaved: string;
  lastConfirmed: string;
  current: boolean;
};

export function placeKey(place: SourcePlace): string {
  if (place.kind === "web") {
    return `web:${place.address}`;
  }
  return `local:${place.importIdentity}`;
}
