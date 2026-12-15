export type Course = {
  id: string;
  title: string;
};

export type WebPlace = {
  kind: "web";
  address: string;
  // The name the student saw, such as "Syllabus.pdf". A web address alone often
  // has no file name in it (Canvas ends in "/download"), so the library keeps
  // the name beside the identity instead of guessing one from the URL.
  displayName?: string;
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

// Two saves in one course are compared by word overlap only (PR 42). The rule
// returns only `separate` or `flag` for now; `merge` is kept for when
// automatic merging returns with a split action (PR 45 review).
export type SameDocumentDecision =
  | { kind: "separate" }
  | { kind: "merge" }
  | { kind: "flag" };

export type SaveInput = {
  place: SourcePlace;
  canvasAttachment?: boolean;
  bytes: Uint8Array;
  course: Course | null;
  failureReason: string | null;
  day: string;
};

// What a stored save did (follow-up plan Step 3): the first save from this
// place, a new copy of a document already saved, or the same bytes again
// (nothing changed). Additive: older clients ignore it.
export type SaveCopy = "new" | "new-copy" | "same-copy";

export type SaveResult =
  | {
      stored: true;
      documentId: string;
      versionId: string;
      firstSaved: string;
      lastConfirmed: string;
      jobId: string | null;
      copy: SaveCopy;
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

// A web place the library already has (GET /places?address=).
export type SavedPlace = {
  documentId: string;
  courseId: string | null;
  // The last day this document was saved or confirmed (YYYY-MM-DD).
  lastConfirmed: string | null;
  copies: number;
};
