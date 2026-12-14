import type { WordIndexSearch } from "../index/word-index.ts";
import type { LibraryStore } from "../store.ts";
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
// Only the second pass drops question words and common English function
// words. A full match must still include them (including literal "or"/"not").
const FALLBACK_STOP_WORDS = new Set([
  "when", "where", "what", "which", "who", "whom", "whose", "why", "how",
  "am", "is", "are", "was", "were", "be", "been", "being",
  "do", "does", "did", "have", "has", "had", "can", "could", "will", "would", "should",
  "i", "me", "my", "we", "our", "you", "your", "it", "its", "they", "their",
  "a", "an", "the", "this", "that", "these", "those", "and", "or", "not", "but",
  "at", "by", "for", "from", "in", "of", "on", "to", "with",
]);
// Letters, numbers and combining marks.
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
// How much text to keep before the first match when a preview is cut.
const PREVIEW_LEAD = 40;

// User text becomes literal words: punctuation and FTS operators are not
// passed through, repeats are dropped, and the count is bounded. Words are
// NFC-normalized like the derived index but retain their case. SQLite's own
// tokenizer performs matching and case folding; JavaScript Unicode casing can
// otherwise turn a valid indexed letter into one unicode61 does not recognize.
export function queryWords(query: unknown): string[] {
  if (typeof query !== "string") {
    return [];
  }
  const words: string[] = [];
  for (const match of query.normalize("NFC").matchAll(WORD)) {
    const word = match[0];
    if (word.length > 0 && !words.includes(word)) {
      words.push(word);
    }
    if (words.length === MAX_QUERY_WORDS) {
      break;
    }
  }
  return words;
}

function fallbackWords(query: string, original: string[]): string[] {
  // Only the raw query distinguishes "I'd" from a standalone "D". Strip
  // attached suffixes first so even "wouldn't've" loses the whole negative.
  const cleaned = query
    .replace(/(?<=[\p{L}\p{N}\p{M}])['’](?:s|m|d|ll|re|ve)(?![\p{L}\p{N}\p{M}])/giu, "")
    .replace(/(?<![\p{L}\p{N}\p{M}])[a-z]+n['’]t(?![\p{L}\p{N}\p{M}])/giu, " ");
  // Removing a fragment must not admit terms beyond the original 32-word cap.
  const words = cleaned === query
    ? original
    : queryWords(cleaned).filter((word) => original.includes(word));
  const seen = new Set<string>();
  const content: string[] = [];
  for (const word of words) {
    // ASCII case variants count once. Keep the original literal for FTS
    // and avoid conflating letters outside unicode61's case table.
    const key = /^[a-z0-9]+$/i.test(word) ? word.toLowerCase() : word;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!FALLBACK_STOP_WORDS.has(key)) content.push(word);
  }
  // Count distinct words before removing function words ("when exam").
  return seen.size >= 2 ? content : [];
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

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// FTS matches the NFC projection. Display and references still use the exact
// original passage, so translate its match offset across complete graphemes.
// If a tokenizer boundary is inside a grapheme, keep that grapheme intact at
// the preview's leading context rather than treating normalized text as source.
function sourceMatchOffset(text: string, normalizedOffset: number): number {
  let normalized = 0;
  let original = 0;
  for (const { segment } of graphemes.segment(text)) {
    const length = codePointLength(segment.normalize("NFC"));
    if (normalized + length > normalizedOffset) {
      return original;
    }
    normalized += length;
    original += codePointLength(segment);
  }
  return original;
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
  documentId?: string,
): SearchResult {
  const words = queryWords(request.query);
  if (words.length === 0) {
    return { status: "ok", mode: "keyword", items: [] };
  }
  const first = searchResult(store, request, store.matchWordIndex(request.courseId, words), documentId);
  // Decide after checking membership and read identity. A stale row is not a hit.
  if (first.status !== "ok" || first.items.length || words.length < 2) {
    return first;
  }
  const content = fallbackWords(request.query, words);
  if (!content.length) return first;
  return searchResult(store, request, store.matchWordIndex(request.courseId, content, "any"), documentId);
}

function searchResult(
  store: LibraryStore,
  request: SearchRequest,
  found: WordIndexSearch,
  documentId?: string,
): SearchResult {
  if (found.status === "unavailable") {
    return { status: "index_unavailable", mode: "keyword", items: [] };
  }
  const limit = clampLimit(request.limit);
  const items: SearchHit[] = [];
  for (const match of found.matches) {
    if (documentId && documentId !== match.documentId) continue;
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
    // The reader chose this passage with the same FTS tokenizer as the
    // document match. Do not reinterpret its words with JavaScript regexes.
    const passage = read.passages.find((item) => item.passageId === match.passageId);
    if (!passage || !Number.isSafeInteger(match.firstMatch) || match.firstMatch < 0) {
      continue;
    }
    items.push({
      ref: {
        courseId: request.courseId,
        documentId: read.documentId,
        versionId: read.versionId,
        textReadId: read.textReadId,
        passageId: passage.passageId,
      },
      title: document.documentTitle,
      preview: preview(passage.text, sourceMatchOffset(passage.text, match.firstMatch)),
      location: passage.location,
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
