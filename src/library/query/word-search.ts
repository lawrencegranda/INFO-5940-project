import type { LibraryStore, ReadPassage } from "../store.ts";
import {
  FETCH_MAX_REFS,
  PREVIEW_MAX_CODE_POINTS,
  QUOTE_MAX_CODE_POINTS,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
  type EvidenceRef,
  type FetchRequest,
  type FetchResult,
  type FetchedPassage,
  type SearchHit,
  type SearchRequest,
  type SearchResult,
} from "./contracts.ts";

// Keyword search and exact passage fetch over the word index (plan Step 9,
// Section 4.2). Both are read-only: no index rebuild, model call or write.
// Mode is "keyword"; this is not hybrid retrieval.

const MAX_QUERY_WORDS = 32;
// Letters, numbers and combining marks.
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
// How much text to keep before the first match when a preview is cut.
const PREVIEW_LEAD = 40;

// Used only to pick the representative passage in JavaScript, applied the
// same way to the query and the passage. Index matching never uses it.
function foldWord(word: string): string {
  return word.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

// User text becomes literal words: punctuation and FTS operators are not
// passed through, repeats are dropped, and the count is bounded. Words are
// only lower-cased (NFC): the index's own tokenizer removes diacritics from
// each quoted word, so query and index fold the same way in every script.
export function queryWords(query: unknown): string[] {
  if (typeof query !== "string") {
    return [];
  }
  const words: string[] = [];
  for (const match of query.normalize("NFC").matchAll(WORD)) {
    const word = match[0].toLowerCase();
    if (word.length > 0 && !words.includes(word)) {
      words.push(word);
    }
    if (words.length === MAX_QUERY_WORDS) {
      break;
    }
  }
  return words;
}

function clampLimit(limit: unknown): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return SEARCH_DEFAULT_LIMIT;
  }
  return Math.min(SEARCH_MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

function codePointLength(text: string): number {
  let length = 0;
  for (const _ of text) length += 1;
  return length;
}

// The query words a passage contains, and the code-point offset of the first.
function passageMatches(
  passage: ReadPassage,
  wanted: ReadonlySet<string>,
): { count: number; first: number } {
  const found = new Set<string>();
  let first = -1;
  for (const match of passage.text.matchAll(WORD)) {
    const word = foldWord(match[0]);
    if (wanted.has(word)) {
      found.add(word);
      if (first < 0) {
        first = codePointLength(passage.text.slice(0, match.index));
      }
    }
  }
  return { count: found.size, first };
}

// The passage with the most distinct query words; the earliest on a tie.
// When the words are spread over passages, the preview is only one of them.
function representative(
  passages: ReadPassage[],
  wanted: ReadonlySet<string>,
): { passage: ReadPassage; first: number } | null {
  let best: { passage: ReadPassage; count: number; first: number } | null = null;
  for (const passage of passages) {
    const { count, first } = passageMatches(passage, wanted);
    if (count > 0 && (!best || count > best.count)) {
      best = { passage, count, first };
    }
  }
  return best ? { passage: best.passage, first: best.first } : null;
}

function preview(text: string, firstMatch: number): string {
  const chars = Array.from(text);
  if (chars.length <= PREVIEW_MAX_CODE_POINTS) {
    return text;
  }
  const start = Math.max(
    0,
    Math.min(firstMatch - PREVIEW_LEAD, chars.length - PREVIEW_MAX_CODE_POINTS),
  );
  return chars.slice(start, start + PREVIEW_MAX_CODE_POINTS).join("");
}

export function searchCourse(
  store: LibraryStore,
  request: SearchRequest,
): SearchResult {
  const words = queryWords(request.query);
  if (words.length === 0) {
    return { status: "ok", mode: "keyword", items: [] };
  }
  const found = store.matchWordIndex(request.courseId, words);
  if (found.status === "unavailable") {
    return { status: "index_unavailable", mode: "keyword", items: [] };
  }
  const limit = clampLimit(request.limit);
  const wanted = new Set(words.map(foldWord));
  const items: SearchHit[] = [];
  for (const match of found.matches) {
    if (items.length === limit) {
      break;
    }
    // Recheck membership and skip an entry that no longer names the
    // document's selected read (a refresh has not run yet).
    const document = store.getDocument(match.documentId);
    if (!document || document.courseId !== request.courseId) {
      continue;
    }
    const read = store.selectedRead(match.documentId);
    if (
      !read ||
      read.versionId !== match.versionId ||
      read.textReadId !== match.textReadId
    ) {
      continue;
    }
    const best = representative(read.passages, wanted);
    if (!best) {
      continue;
    }
    items.push({
      ref: {
        courseId: request.courseId,
        documentId: read.documentId,
        versionId: read.versionId,
        textReadId: read.textReadId,
        passageId: best.passage.passageId,
      },
      title: document.documentTitle,
      preview: preview(best.passage.text, best.first),
      location: best.passage.location,
      firstSaved: document.firstSaved ?? "",
      lastConfirmed: document.lastConfirmed ?? "",
    });
  }
  return { status: "ok", mode: "keyword", items };
}

function isEvidenceRef(value: unknown): value is EvidenceRef {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const ref = value as Record<string, unknown>;
  return ["courseId", "documentId", "versionId", "textReadId", "passageId"].every(
    (key) => typeof ref[key] === "string",
  );
}

// Each requested passage, in order. A missing, foreign, unfiled or
// non-successful reference, or one past the first 50, is listed in `missing`
// without saying why. A retained older successful read stays fetchable.
export function fetchPassages(
  store: LibraryStore,
  request: FetchRequest,
): FetchResult {
  const items: FetchedPassage[] = [];
  const missing: EvidenceRef[] = [];
  const refs = Array.isArray(request.refs) ? request.refs : [];
  refs.forEach((ref, index) => {
    if (!isEvidenceRef(ref)) {
      return;
    }
    if (index >= FETCH_MAX_REFS || ref.courseId !== request.courseId) {
      missing.push(ref);
      return;
    }
    const document = store.getDocument(ref.documentId);
    const passage =
      document && document.courseId === request.courseId
        ? store.findPassage(ref)
        : null;
    if (!passage) {
      missing.push(ref);
      return;
    }
    const chars = Array.from(passage.text);
    const end = Math.min(chars.length, QUOTE_MAX_CODE_POINTS);
    const complete = end === chars.length;
    items.push({
      ref,
      quote: complete ? passage.text : chars.slice(0, end).join(""),
      location: passage.location,
      complete,
      returnedRange: { start: 0, end },
      totalCharacters: chars.length,
    });
  });
  return { items, missing };
}
