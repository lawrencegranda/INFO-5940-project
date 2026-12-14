import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Course, PassageDraft } from "../../src/library/domain.ts";
import {
  PREVIEW_MAX_CODE_POINTS,
  QUOTE_MAX_CODE_POINTS,
  type EvidenceRef,
} from "../../src/library/query/contracts.ts";
import {
  fetchPassages,
  queryWords,
  searchCourse,
} from "../../src/library/query/word-search.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

// Step 9 of the model and search plan: searchCourse and fetchPassages.

const info: Course = { id: "info-5940", title: "INFO 5940" };
const cs: Course = { id: "cs-4780", title: "CS 4780" };

let counter = 0;
function addDocument(
  store: LibraryStore,
  passages: PassageDraft[],
  options: { course?: Course | null; title?: string; day?: string } = {},
) {
  counter += 1;
  const saved = store.save({
    place: { kind: "web", address: `https://canvas.example.edu/file-${counter}` },
    bytes: Buffer.from(`file ${counter}`),
    course: options.course === undefined ? info : options.course,
    failureReason: null,
    day: options.day ?? "2026-12-08",
  });
  if (!saved.stored) throw new Error("Expected the original to be stored.");
  store.recordExtraction(
    saved.versionId,
    {
      status: "success",
      text: passages.map((p) => p.text).join(""),
      passages,
      reason: null,
    },
    options.day ?? "2026-12-08",
  );
  if (options.title !== undefined) setMeta(store, saved.documentId, options.course ?? info, options.title);
  store.refreshWordIndex(saved.documentId);
  return saved;
}

function setMeta(store: LibraryStore, documentId: string, course: Course | null, title?: string) {
  const document = store.getDocument(documentId);
  if (!document) throw new Error("Expected the document.");
  const updated = store.updateMetadata(documentId, {
    expectedRevision: document.revision,
    title: title ?? document.documentTitle,
    folder: "",
    tags: [],
    authorityNote: "",
    course,
  });
  if (updated.kind !== "ok") throw new Error(`Metadata update failed: ${updated.kind}`);
}

const page = (text: string, n: number): PassageDraft => ({
  text,
  location: { kind: "page", page: n },
});

describe("query words", () => {
  it("keeps NFC literal words without rewriting their case or duplicating exact terms", () => {
    expect(queryWords("  Monday's  DEADLINE, deadline! deadline ")).toEqual(["Monday", "s", "DEADLINE", "deadline"]);
    expect(queryWords("Cafe\u0301 RÉSUMÉ")).toEqual(["Café", "RÉSUMÉ"]);
    expect(queryWords('mon* OR "friday" NOT ^exam')).toEqual(["mon", "OR", "friday", "NOT", "exam"]);
    // These two letters are not equivalent in unicode61's older case table.
    expect(queryWords("\u13a0 \uab70 \u13a0")).toEqual(["\u13a0", "\uab70"]);
    expect(queryWords("?!... ---")).toEqual([]);
    expect(queryWords(42)).toEqual([]);
    expect(queryWords(Array.from({ length: 40 }, (_, i) => `w${i}`).join(" "))).toHaveLength(32);
  });
});

describe("searchCourse", () => {
  it("returns an exact reference to the representative passage with document details", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(
        store,
        [page("Welcome to the course.", 1), page("Project report due Monday at noon.", 2)],
        { title: "Week 1 syllabus" },
      );
      const read = store.selectedRead(saved.documentId);
      if (!read) throw new Error("Expected a selected read.");

      const result = searchCourse(store, { courseId: info.id, query: "report Monday" });
      expect(result).toEqual({
        status: "ok",
        mode: "keyword",
        items: [
          {
            ref: {
              courseId: info.id,
              documentId: saved.documentId,
              versionId: saved.versionId,
              textReadId: read.textReadId,
              passageId: read.passages[1]?.passageId,
            },
            title: "Week 1 syllabus",
            preview: "Project report due Monday at noon.",
            location: { kind: "page", page: 2 },
            firstSaved: "2026-12-08",
            lastConfirmed: "2026-12-08",
          },
        ],
      });
    } finally {
      cleanup();
    }
  });

  it("tries every word first, ignores case and accents, and keeps operators literal", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Résumé workshop on Monday.", 1)]);
      const ids = (query: string) =>
        searchCourse(store, { courseId: info.id, query }).items.map((i) => i.ref.documentId);

      expect(ids("RESUME monday monday")).toEqual([saved.documentId]);
      // Neither query has a full hit. Monday is a partial match in both.
      expect(ids("monday friday")).toEqual([saved.documentId]);
      expect(ids("monday OR friday")).toEqual([saved.documentId]);
      expect(ids("mon*")).toEqual([]);
      expect(ids('"workshop"')).toEqual([saved.documentId]);
      expect(ids("NOT friday")).toEqual([]);
      // The store's reader quotes each word even when a caller skips queryWords.
      const raw = (words: string[]) => store.matchWordIndex(info.id, words);
      expect(raw(["work*"])).toEqual({ status: "ok", matches: [] });
      expect(raw(["monday OR friday"])).toEqual({ status: "ok", matches: [] });
      expect(raw(['monday" OR "friday'])).toEqual({ status: "ok", matches: [] });
      expect(searchCourse(store, { courseId: info.id, query: "  ?! " })).toEqual({
        status: "ok",
        mode: "keyword",
        items: [],
      });
    } finally {
      cleanup();
    }
  });

  it("keeps full hits exclusive, even for function words and literal FTS operators", () => {
    const { store, cleanup } = tempStore();
    try {
      const exact = addDocument(store, [page("The exam is Monday OR Friday, NOT Tuesday.", 1)]);
      addDocument(store, [page("Exam Monday Friday Tuesday.", 1)]);
      const match = vi.spyOn(store, "matchWordIndex");
      for (const query of ["the is", "monday OR friday", "NOT Tuesday"]) {
        const result = searchCourse(store, { courseId: info.id, query });
        expect(result.items.map((hit) => hit.ref.documentId)).toEqual([exact.documentId]);
      }
      expect(match).toHaveBeenCalledTimes(3);
    } finally {
      cleanup();
    }
  });

  it("does not retry single words, repeated words or questions with only function words", () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, [page("The draft is due Monday.", 1)]);
      const match = vi.spyOn(store, "matchWordIndex");
      for (const query of ["exam", "exam exam", "Exam EXAM", "When is the", "What do I do?"]) {
        expect(searchCourse(store, { courseId: info.id, query })).toEqual({
          status: "ok", mode: "keyword", items: [],
        });
      }
      expect(match).toHaveBeenCalledTimes(5);
      expect(searchCourse(store, { courseId: info.id, query: "mon* OR fri* NOT exam" }).items).toEqual([]);
      expect(searchCourse(store, { courseId: info.id, query: "When is the draft?" }).items).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it.each([
    "When's the midterm?",
    "What's on the quiz?",
    "What’s on the quiz?",
    "I'm lost, where's the lecture?",
    "I don't know when the midterm is",
  ])("does not retrieve unrelated apostrophe fragments for %s", (query) => {
    const { store, cleanup } = tempStore();
    try {
      const text = "Each student's laptop must stay closed. It's the instructor's rule and you can't or don't argue.";
      addDocument(store, [page(text, 1)]);
      expect(searchCourse(store, { courseId: info.id, query })).toEqual({
        status: "ok", mode: "keyword", items: [],
      });
    } finally {
      cleanup();
    }
  });

  it.each(["'", "’"])("uses only content words for contracted questions with %s", (apostrophe) => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Assignment 2 is due December 16", 1)]);
      addDocument(store, [page("Each student's laptop must stay closed.", 1)]);
      const match = vi.spyOn(store, "matchWordIndex");
      const query = `When${apostrophe}s Assignment 2 due?`;
      const result = searchCourse(store, { courseId: info.id, query });
      expect(result.items.map((item) => item.ref.documentId)).toEqual([saved.documentId]);
      expect(match).toHaveBeenLastCalledWith(info.id, ["Assignment", "2", "due"], "any");

      const contractions = "I'm lost, I'd know you'll see they're here, we've tried, don't can't isn't wouldn't've"
        .replaceAll("'", apostrophe);
      searchCourse(store, { courseId: info.id, query: contractions });
      expect(match).toHaveBeenLastCalledWith(info.id, ["lost", "know", "see", "here", "tried"], "any");
    } finally {
      cleanup();
    }
  });

  it("keeps standalone letters even when the same letter is also a suffix", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Group D meets upstairs.", 1)]);
      for (const query of ["Section D room", "I'd like section d room"]) {
        const result = searchCourse(store, { courseId: info.id, query });
        expect(result.items.map((hit) => hit.ref.documentId)).toEqual([saved.documentId]);
      }
      const match = vi.spyOn(store, "matchWordIndex");
      searchCourse(store, { courseId: info.id, query: "I'm T D S M room" });
      expect(match).toHaveBeenLastCalledWith(info.id, ["T", "D", "S", "M", "room"], "any");
    } finally {
      cleanup();
    }
  });

  it("preserves the original all-words pass and never counts a suffix as a second word", () => {
    const { store, cleanup } = tempStore();
    try {
      const exact = addDocument(store, [page("When's the midterm?", 1)]);
      addDocument(store, [page("When the midterm starts. Lab hours.", 1)]);
      const match = vi.spyOn(store, "matchWordIndex");
      const result = searchCourse(store, { courseId: info.id, query: "When’s the midterm?" });
      expect(result.items.map((hit) => hit.ref.documentId)).toEqual([exact.documentId]);
      expect(match).toHaveBeenCalledWith(info.id, ["When", "s", "the", "midterm"]);
      expect(searchCourse(store, { courseId: info.id, query: "lab's LAB" }).items).toEqual([]);
      expect(match).toHaveBeenCalledTimes(2);
    } finally {
      cleanup();
    }
  });

  it("keeps the original word limit and the base word of a possessive on retry", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Instructor guidance.", 1)]);
      const result = searchCourse(store, { courseId: info.id, query: "instructor’s materials" });
      expect(result.items.map((hit) => hit.ref.documentId)).toEqual([saved.documentId]);

      // The suffix occupies a slot on the first pass. Removing it must
      // not bring the 33rd word into scope on the second pass.
      const filler = Array.from({ length: 30 }, (_, index) => `term${index}`).join(" ");
      const query = `What's ${filler} instructor`;
      expect(searchCourse(store, { courseId: info.id, query })).toEqual({
        status: "ok", mode: "keyword", items: [],
      });
    } finally {
      cleanup();
    }
  });

  it("orders partial hits by distinct words across passages, then FTS rank and document ID", () => {
    const { store, cleanup } = tempStore();
    try {
      const filler = "context ".repeat(70);
      const broad = addDocument(store, [page("lab", 1), page(`${filler}exam report`, 2)]);
      const frequent = addDocument(store, [page("exam report exam report", 1)]);
      const ties = ["red", "blue"].map((color) =>
        addDocument(store, [page(`exam report ${color}`, 1)]).documentId,
      );
      // "quiz" has high FTS weight but covers just one distinct word.
      const rare = addDocument(store, [page("quiz quiz quiz quiz", 1)]);
      const query = "quiz Quiz quiz lab exam report absent";
      const hits = searchCourse(store, { courseId: info.id, query }).items;
      expect(hits.map((hit) => hit.ref.documentId)).toEqual([
        broad.documentId, frequent.documentId, ...ties.sort(), rare.documentId,
      ]);
      expect(hits[0]?.location).toEqual({ kind: "page", page: 2 });
      expect(hits[0]?.preview).toContain("exam report");
      expect(Array.from(hits[0]!.preview)).toHaveLength(PREVIEW_MAX_CODE_POINTS);
      expect(searchCourse(store, { courseId: info.id, query, limit: 2 }).items).toEqual(hits.slice(0, 2));
      expect(fetchPassages(store, { courseId: info.id, refs: [hits[0]!.ref] }).items[0]?.quote)
        .toBe(`${filler}exam report`);
    } finally {
      cleanup();
    }
  });

  it("falls back within the current course and stops returning moved or unfiled sources", () => {
    const { store, cleanup } = tempStore();
    try {
      const source = addDocument(store, [page("Assignment 2 is due December 16", 1)]);
      const other = addDocument(store, [page("When is Assignment 2 due?", 1)], { course: cs });
      const query = "When is Assignment 2 due?";
      const search = (courseId: string) => searchCourse(store, { courseId, query }).items;
      const hits = search(info.id);
      expect(hits.map((hit) => hit.ref.documentId)).toEqual([source.documentId]);
      expect(search(cs.id).map((hit) => hit.ref.documentId)).toEqual([other.documentId]);
      setMeta(store, source.documentId, cs);
      expect(search(info.id)).toEqual([]);
      expect(fetchPassages(store, { courseId: info.id, refs: [hits[0]!.ref] }).missing).toEqual([hits[0]!.ref]);
      setMeta(store, other.documentId, null);
      expect(search(cs.id).map((hit) => hit.ref.documentId)).toEqual([source.documentId]);
      setMeta(store, source.documentId, null);
      expect(search(cs.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("propagates index failure on either pass and never retries an unavailable index", () => {
    const { store, cleanup } = tempStore();
    try {
      for (const failAt of [1, 2]) {
        let calls = 0;
        const broken: LibraryStore = {
          ...store,
          matchWordIndex: () => ++calls === failAt
            ? { status: "unavailable", reason: "no FTS5" }
            : { status: "ok", matches: [] },
        };
        expect(searchCourse(broken, { courseId: info.id, query: "exam Monday" })).toEqual({
          status: "index_unavailable", mode: "keyword", items: [],
        });
        expect(calls).toBe(failAt);
      }
    } finally {
      cleanup();
    }
  });

  it("finds a word whose accent the index keeps (fast-check seed 20261209 counterexample)", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("йa a ", 1), page("Ёлка и café.", 2)]);
      const ids = (query: string) =>
        searchCourse(store, { courseId: info.id, query }).items.map((i) => i.ref.documentId);
      expect(ids("йa")).toEqual([saved.documentId]);
      expect(ids("ЁЛКА")).toEqual([saved.documentId]);
      expect(ids("CAFE")).toEqual([saved.documentId]);
    } finally {
      cleanup();
    }
  });

  it.each([
    ["Greek final sigma", "The symbol is \u03bf\u03c2.", "\u03bf\u03c3"],
    ["long s", "The \u017feminar is scheduled.", "seminar"],
    ["a combining-mark token boundary", "The expression is a\u0305b.", "a"],
    ["decomposed Cyrillic", "The label is \u0438\u0306a.", "\u0439a"],
    ["decomposed Greek", "The symbol is \u03bf\u0301.", "\u03cc"],
    ["literal Cherokee case", "The label is \u13a0.", "\u13a0"],
  ])("uses FTS matching for %s while retaining the original exact passage", (_name, body, query) => {
    const { store, cleanup } = tempStore();
    try {
      // Canonical composition shortens this prefix by 400 code points. The
      // preview must map the index's match position back to the original text.
      const original = `${"e\u0301 ".repeat(400)}${body}${" tail".repeat(40)}`;
      const saved = addDocument(store, [page("Welcome information only.", 1), page(original, 3)]);
      const read = store.selectedRead(saved.documentId)!;
      const result = searchCourse(store, { courseId: info.id, query });
      expect(result.status).toBe("ok");
      expect(result.items).toHaveLength(1);
      const hit = result.items[0]!;
      expect(hit.ref).toEqual({
        courseId: info.id,
        documentId: saved.documentId,
        versionId: saved.versionId,
        textReadId: read.textReadId,
        passageId: read.passages[1]!.passageId,
      });
      expect(hit.location).toEqual({ kind: "page", page: 3 });
      expect(hit.preview).toContain(body);
      expect(original).toContain(hit.preview);
      expect(Array.from(hit.preview).length).toBeLessThanOrEqual(PREVIEW_MAX_CODE_POINTS);
      expect(fetchPassages(store, { courseId: info.id, refs: [hit.ref] }).items[0]).toMatchObject({
        ref: hit.ref,
        quote: original,
        location: { kind: "page", page: 3 },
        complete: true,
      });
      expect(searchCourse(store, { courseId: cs.id, query }).items).toEqual([]);
      expect(searchCourse(store, { courseId: info.id, query })).toEqual(result);
    } finally {
      cleanup();
    }
  });

  it("does not write or rebuild when matching normalized Unicode and fetching its original", () => {
    const dir = mkdtempSync(join(tmpdir(), "course-query-read-only-"));
    const store = openStore(dir);
    try {
      const saved = addDocument(store, [page("The \u017feminar covers \u03bf\u0301.", 4)]);
      const beforeDatabase = readFileSync(join(dir, "library.sqlite"));
      const beforeOriginal = store.openBytes(saved.versionId);
      const result = searchCourse(store, { courseId: info.id, query: "seminar \u03cc" });
      expect(result.items).toHaveLength(1);
      const fetched = fetchPassages(store, { courseId: info.id, refs: [result.items[0]!.ref] });
      expect(fetched.items[0]?.quote).toBe("The \u017feminar covers \u03bf\u0301.");
      expect(readFileSync(join(dir, "library.sqlite"))).toEqual(beforeDatabase);
      expect(store.openBytes(saved.versionId)).toEqual(beforeOriginal);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a valid FTS phrase spanning passages usable without poisoning later queries", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("a", 2), page("b", 5)]);
      const read = store.selectedRead(saved.documentId)!;
      // unicode61 treats the combining overline as a separator. The quoted
      // literal therefore matches the phrase across the document's passages.
      const combined = searchCourse(store, { courseId: info.id, query: "a\u0305b" });
      expect(combined.status).toBe("ok");
      expect(combined.items).toHaveLength(1);
      expect(combined.items[0]?.ref.passageId).toBe(read.passages[0]?.passageId);
      expect(combined.items[0]?.preview).toBe("a");
      expect(combined.items[0]?.location).toEqual({ kind: "page", page: 2 });
      expect(fetchPassages(store, { courseId: info.id, refs: [combined.items[0]!.ref] })
        .items[0]?.quote).toBe("a");

      const later = searchCourse(store, { courseId: info.id, query: "b" });
      expect(later.status).toBe("ok");
      expect(later.items[0]?.ref.passageId).toBe(read.passages[1]?.passageId);
    } finally {
      cleanup();
    }
  });

  it("takes highlight offsets from the matched document rather than another FTS row", () => {
    const { store, cleanup } = tempStore();
    try {
      // Same terms and lengths in reverse passage order. An unconstrained
      // highlight from the first row would incorrectly cite the second
      // document's first passage, which contains no "lab" at all.
      addDocument(store, [page("lab exam ", 1), page("exam ", 2)], { course: null });
      const saved = addDocument(store, [page("exam ", 1), page("lab exam ", 2)], { course: null });
      setMeta(store, saved.documentId, info);
      const read = store.selectedRead(saved.documentId)!;
      const result = searchCourse(store, { courseId: info.id, query: "lab" });
      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.ref.passageId).toBe(read.passages[1]?.passageId);
      expect(result.items[0]?.preview).toBe("lab exam ");
      expect(result.items[0]?.location).toEqual({ kind: "page", page: 2 });
      expect(fetchPassages(store, { courseId: info.id, refs: [result.items[0]!.ref] })
        .items[0]?.quote).toBe("lab exam ");
    } finally {
      cleanup();
    }
  });

  it("reads course membership at query time: other course, move and unfile", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Midterm in Statler Hall.", 1)]);
      const ids = (courseId: string) =>
        searchCourse(store, { courseId, query: "midterm" }).items.map((i) => i.ref.documentId);
      expect(ids(info.id)).toEqual([saved.documentId]);
      expect(ids(cs.id)).toEqual([]);

      setMeta(store, saved.documentId, cs);
      expect(ids(info.id)).toEqual([]);
      expect(ids(cs.id)).toEqual([saved.documentId]);

      setMeta(store, saved.documentId, null);
      expect(ids(info.id)).toEqual([]);
      expect(ids(cs.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("follows a newer successful read without a manual refresh", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Quiz on Tuesday.", 1)]);
      store.recordExtraction(
        saved.versionId,
        { status: "success", text: "Quiz on Thursday.", passages: [page("Quiz on Thursday.", 1)], reason: null },
        "2026-12-09",
      );
      const ids = (query: string) =>
        searchCourse(store, { courseId: info.id, query }).items.map((i) => i.ref.documentId);
      expect(ids("thursday")).toEqual([saved.documentId]);
      expect(ids("quiz")).toEqual([saved.documentId]);
      expect(ids("tuesday")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("skips an index entry that no longer names the selected read", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Quiz on Tuesday.", 1)]);
      const old = store.selectedRead(saved.documentId);
      if (!old) throw new Error("Expected a selected read.");
      store.recordExtraction(
        saved.versionId,
        { status: "success", text: "Quiz on Thursday.", passages: [page("Quiz on Thursday.", 1)], reason: null },
        "2026-12-09",
      );
      // An index that missed the refresh still names the older read.
      const stale: LibraryStore = {
        ...store,
        matchWordIndex: () => ({
          status: "ok",
          matches: [
            {
              documentId: saved.documentId,
              versionId: saved.versionId,
              textReadId: old.textReadId,
              passageId: old.passages[0]!.passageId,
              firstMatch: 0,
            },
          ],
        }),
      };
      // "quiz" is in both reads, but the stale entry is not trusted.
      expect(searchCourse(stale, { courseId: info.id, query: "quiz" }).items).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("rejects representative metadata whose passage is outside the selected read", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("The seminar is Monday.", 1)]);
      const other = addDocument(store, [page("Unrelated private material.", 2)], { course: cs });
      const ownRead = store.selectedRead(saved.documentId)!;
      const otherRead = store.selectedRead(other.documentId)!;
      const stale: LibraryStore = {
        ...store,
        matchWordIndex: () => ({
          status: "ok",
          matches: [{
            documentId: saved.documentId,
            versionId: saved.versionId,
            textReadId: ownRead.textReadId,
            passageId: otherRead.passages[0]!.passageId,
            firstMatch: 0,
          }],
        }),
      };
      expect(searchCourse(stale, { courseId: info.id, query: "seminar" }).items).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("ranks deterministically and bounds the limit (default 10, at most 50)", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = Array.from({ length: 55 }, (_, i) =>
        addDocument(store, [page(`Lab ${i} uses the same keyword.`, 1)]),
      );
      const search = (limit?: number) =>
        searchCourse(store, { courseId: info.id, query: "keyword", limit }).items.map(
          (item) => item.ref.documentId,
        );
      const all = search(50);
      expect(all).toHaveLength(50);
      // Equal scores fall back to document ID order.
      expect(all).toEqual([...all].sort());
      expect(all).toEqual(search(50));
      expect(search()).toEqual(all.slice(0, 10));
      expect(search(500)).toEqual(all);
      expect(search(0)).toEqual(all.slice(0, 1));
      expect(search(2.9)).toEqual(all.slice(0, 2));
      expect(search(Number.NaN)).toEqual(all.slice(0, 10));
      expect(new Set(all).size).toBe(50);
      expect(saved).toHaveLength(55);
    } finally {
      cleanup();
    }
  });

  it("cuts a long preview to 320 code points around the first match", () => {
    const { store, cleanup } = tempStore();
    try {
      const filler = "🙂 filler ".repeat(100);
      const text = `${filler}The final exam is in Barton Hall. ${filler}`;
      addDocument(store, [page(text, 4)]);
      const [hit] = searchCourse(store, { courseId: info.id, query: "Barton" }).items;
      if (!hit) throw new Error("Expected a hit.");
      expect(Array.from(hit.preview)).toHaveLength(PREVIEW_MAX_CODE_POINTS);
      expect(hit.preview).toContain("The final exam is in Barton Hall.");
      expect(text).toContain(hit.preview);
      expect(hit.location).toEqual({ kind: "page", page: 4 });
    } finally {
      cleanup();
    }
  });

  it("reports index_unavailable when the index cannot be read", () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, [page("Anything at all.", 1)]);
      const broken: LibraryStore = {
        ...store,
        matchWordIndex: () => ({ status: "unavailable", reason: "no FTS5" }),
      };
      expect(searchCourse(broken, { courseId: info.id, query: "anything" })).toEqual({
        status: "index_unavailable",
        mode: "keyword",
        items: [],
      });
    } finally {
      cleanup();
    }
  });
});

describe("fetchPassages", () => {
  function refsFor(store: LibraryStore, documentId: string, courseId = info.id): EvidenceRef[] {
    const read = store.selectedRead(documentId);
    if (!read) throw new Error("Expected a selected read.");
    return read.passages.map((p) => ({
      courseId,
      documentId: read.documentId,
      versionId: read.versionId,
      textReadId: read.textReadId,
      passageId: p.passageId,
    }));
  }

  it("returns each requested passage in order with its location and full quote", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("First page.", 1), page("Second page.", 2)]);
      const [first, second] = refsFor(store, saved.documentId);
      if (!first || !second) throw new Error("Expected two references.");
      expect(fetchPassages(store, { courseId: info.id, refs: [second, first] })).toEqual({
        items: [
          {
            ref: second,
            quote: "Second page.",
            location: { kind: "page", page: 2 },
            complete: true,
            returnedRange: { start: 0, end: 12 },
            totalCharacters: 12,
          },
          {
            ref: first,
            quote: "First page.",
            location: { kind: "page", page: 1 },
            complete: true,
            returnedRange: { start: 0, end: 11 },
            totalCharacters: 11,
          },
        ],
        missing: [],
      });
    } finally {
      cleanup();
    }
  });

  it("lists foreign, unfiled, moved and broken references as missing", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Course text.", 1)]);
      const other = addDocument(store, [page("Other course text.", 1)], { course: cs });
      const [ref] = refsFor(store, saved.documentId);
      const [otherRef] = refsFor(store, other.documentId, info.id);
      if (!ref || !otherRef) throw new Error("Expected references.");
      const broken = [
        { ...ref, courseId: cs.id },
        otherRef,
        { ...ref, passageId: "missing" },
        { ...ref, versionId: other.versionId },
      ];
      expect(fetchPassages(store, { courseId: info.id, refs: broken })).toEqual({
        items: [],
        missing: broken,
      });

      setMeta(store, saved.documentId, cs);
      expect(fetchPassages(store, { courseId: info.id, refs: [ref] }).missing).toEqual([ref]);
      setMeta(store, saved.documentId, null);
      expect(fetchPassages(store, { courseId: info.id, refs: [ref] }).missing).toEqual([ref]);
    } finally {
      cleanup();
    }
  });

  it("keeps an older successful read fetchable by its exact reference", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("Old wording.", 1)]);
      const [oldRef] = refsFor(store, saved.documentId);
      if (!oldRef) throw new Error("Expected a reference.");
      store.recordExtraction(
        saved.versionId,
        { status: "success", text: "New wording.", passages: [page("New wording.", 1)], reason: null },
        "2026-12-09",
      );
      store.refreshWordIndex(saved.documentId);
      const fetched = fetchPassages(store, { courseId: info.id, refs: [oldRef] });
      expect(fetched.items.map((item) => item.quote)).toEqual(["Old wording."]);
      expect(searchCourse(store, { courseId: info.id, query: "old" }).items).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("caps a quote at 8,000 code points and says it is incomplete", () => {
    const { store, cleanup } = tempStore();
    try {
      const long = "😀".repeat(9_000);
      const saved = addDocument(store, [page(long, 1)]);
      const [ref] = refsFor(store, saved.documentId);
      if (!ref) throw new Error("Expected a reference.");
      const [item] = fetchPassages(store, { courseId: info.id, refs: [ref] }).items;
      expect(item?.complete).toBe(false);
      expect(item?.totalCharacters).toBe(9_000);
      expect(item?.returnedRange).toEqual({ start: 0, end: QUOTE_MAX_CODE_POINTS });
      expect(Array.from(item?.quote ?? "")).toHaveLength(QUOTE_MAX_CODE_POINTS);
      expect(long.startsWith(item?.quote ?? "x")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("fetches at most 50 references and lists the rest as missing", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = addDocument(store, [page("One passage.", 1)]);
      const [ref] = refsFor(store, saved.documentId);
      if (!ref) throw new Error("Expected a reference.");
      const refs = Array.from({ length: 53 }, () => ref);
      const result = fetchPassages(store, { courseId: info.id, refs });
      expect(result.items).toHaveLength(50);
      expect(result.missing).toHaveLength(3);
    } finally {
      cleanup();
    }
  });
});
