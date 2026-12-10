import type { PassageLocation } from "../domain.ts";

// The search/fetch payload accepted on Issue #14 (plan Section 4.2). Iris's
// routes, Safi's MCP tools and Lawrence's Ask return these types unchanged.

export type EvidenceRef = {
  courseId: string;
  documentId: string;
  versionId: string;
  textReadId: string;
  passageId: string;
};

export type SearchRequest = { courseId: string; query: string; limit?: number };

export type SearchHit = {
  ref: EvidenceRef;
  // The document's editable title; empty when unknown.
  title: string;
  // At most 320 Unicode code points of the representative passage.
  preview: string;
  location: PassageLocation;
  firstSaved: string;
  lastConfirmed: string;
};

export type SearchResult = {
  status: "ok" | "index_unavailable";
  mode: "keyword";
  items: SearchHit[];
};

export type FetchRequest = { courseId: string; refs: EvidenceRef[] };

export type FetchedPassage = {
  ref: EvidenceRef;
  quote: string;
  location: PassageLocation;
  complete: boolean;
  // Unicode code-point offsets within the stored passage.
  returnedRange: { start: number; end: number };
  totalCharacters: number;
};

export type FetchResult = { items: FetchedPassage[]; missing: EvidenceRef[] };

export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 50;
export const PREVIEW_MAX_CODE_POINTS = 320;
export const FETCH_MAX_REFS = 50;
export const QUOTE_MAX_CODE_POINTS = 8_000;
