import fc from "fast-check";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Course, PassageDraft, TextReadStatus } from "../../src/library/domain.ts";
import { WORD_INDEX_TABLE } from "../../src/library/index/word-index.ts";
import {
  PREVIEW_MAX_CODE_POINTS,
  QUOTE_MAX_CODE_POINTS,
  type EvidenceRef,
  type SearchResult,
} from "../../src/library/query/contracts.ts";
import { fetchPassages, queryWords, searchCourse } from "../../src/library/query/word-search.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";

// Steps 10 and 13 of the model and search plan: generated course libraries, read
// histories and queries. Shrinking stays on; FAST_CHECK_SEED replays a run.

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261209);
console.log(`model search fast-check seed ${seed}`);
const runs = (numRuns: number) => ({ seed, numRuns });
const TIMEOUT = 120_000;

const COURSES: Course[] = [
  { id: "info-5940", title: "INFO 5940" },
  { id: "cs-4780", title: "CS 4780" },
];
// Course words, some with accents that the index folds away.
const VOCAB = ["exam", "lab", "monday", "friday", "résumé", "café", "quiz", "report", "week", "hall", "naïve", "project"];
const SEPARATORS = [" ", ", ", ". ", "\n", " - ", " (", ") ", ": "];
const plain = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "");

const dirs: string[] = [];
function libraryDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "course-copilot-"));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// A passage is a run of vocabulary words with mixed punctuation. Tokens are
// kept as vocabulary indices so the expected results never reuse the code.
type GenPassage = { words: number[]; text: string };
const passage: fc.Arbitrary<GenPassage> = fc
  .array(
    fc.record({
      word: fc.nat({ max: VOCAB.length - 1 }),
      sep: fc.constantFrom(...SEPARATORS),
    }),
    { minLength: 1, maxLength: 80 },
  )
  .map((parts) => ({
    words: parts.map((part) => part.word),
    text: parts.map((part) => `${VOCAB[part.word]}${part.sep}`).join(""),
  }));
const successRead = fc.array(passage, { minLength: 1, maxLength: 4 });
const courseChoice = fc.option(fc.nat({ max: COURSES.length - 1 }), { nil: null });

function draft(passages: GenPassage[], status: TextReadStatus = "success") {
  const drafts: PassageDraft[] = passages.map((p, i) => ({ text: p.text, location: { kind: "page", page: i + 1 } }));
  return { status, text: passages.map((p) => p.text).join(""), reason: null, passages: drafts };
}

function setCourse(store: LibraryStore, documentId: string, course: Course | null): void {
  const document = store.getDocument(documentId);
  if (!document) throw new Error("Expected the document.");
  const updated = store.updateMetadata(documentId, {
    expectedRevision: document.revision,
    title: document.documentTitle,
    folder: "",
    tags: [],
    authorityNote: "",
    course,
  });
  if (updated.kind !== "ok") throw new Error(`Metadata update failed: ${updated.kind}`);
}

function save(store: LibraryStore, address: string, bytes: string, course: Course | null, day = "2026-12-08") {
  const saved = store.save({
    place: { kind: "web", address },
    bytes: Buffer.from(bytes),
    course,
    failureReason: null,
    day,
  });
  if (!saved.stored) throw new Error("Expected a stored original.");
  return saved;
}

// Everything a query may not change: index rows, row counts and originals.
function snapshot(dir: string, store: LibraryStore, versionIds: string[]) {
  const db = new DatabaseSync(join(dir, "library.sqlite"), { readOnly: true });
  try {
    const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    return {
      index: db
        .prepare(`SELECT document_id, version_id, text_read_id, body FROM ${WORD_INDEX_TABLE} ORDER BY document_id`)
        .all(),
      counts: ["documents", "versions", "text_reads", "passages"].map(count),
      originals: versionIds.map((id) => Buffer.from(store.openBytes(id) ?? new Uint8Array()).toString("utf8")),
    };
  } finally {
    db.close();
  }
}

describe("property: query words", () => {
  it("are NFC literal, case-preserving, distinct, bounded and stable when searched again", () => {
    const text = fc.oneof(
      fc.string({ maxLength: 200 }),
      fc.string({ unit: "grapheme", maxLength: 80 }),
      fc.array(fc.constantFrom(...VOCAB, "OR", "NOT", "NEAR", "*", '"', "^", "(", ")", ":", "-", "İstanbul"), {
        maxLength: 40,
      }).map((parts) => parts.join(" ")),
    );
    fc.assert(
      fc.property(text, (query) => {
        const words = queryWords(query);
        expect(words.length).toBeLessThanOrEqual(32);
        expect(new Set(words).size).toBe(words.length);
        for (const word of words) {
          expect(word).toMatch(/^[\p{L}\p{N}\p{M}]+$/u);
          expect(word).toBe(word.normalize("NFC"));
          expect(query.normalize("NFC")).toContain(word);
        }
        expect(queryWords(words.join(" "))).toEqual(words);
      }),
      runs(300),
    );
  });
});

describe("property: course search and fetch", () => {
  const corpus = fc.array(
    fc.record({ course: courseChoice, reads: fc.array(successRead, { minLength: 1, maxLength: 2 }) }),
    { minLength: 1, maxLength: 6 },
  );
  const moves = fc.array(fc.record({ doc: fc.nat(), course: courseChoice }), { maxLength: 4 });
  const query = fc
    .record({
      words: fc.uniqueArray(fc.nat({ max: VOCAB.length - 1 }), { minLength: 1, maxLength: 3 }),
      spelling: fc.array(fc.constantFrom("lower", "upper", "plain"), { minLength: 3, maxLength: 3 }),
      gap: fc.constantFrom(" ", "  ", ", ", "? ", "! "),
      repeat: fc.boolean(),
    })
    .map(({ words, spelling, gap, repeat }) => {
      const spelled = words.map((w, i) => {
        const word = VOCAB[w] ?? "";
        const style = spelling[i];
        return style === "upper" ? word.toUpperCase() : style === "plain" ? plain(word) : word;
      });
      return { words, text: (repeat ? [...spelled, spelled[0]] : spelled).join(gap) };
    });

  it("preserves the original all-words hits, ordering, limit and references", () => {
    const frequencies = fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 2, maxLength: 5 });
    fc.assert(
      fc.property(query, frequencies, fc.integer({ min: 1, max: 5 }), (q, counts, limit) => {
        const dir = libraryDir();
        const store = openStore(dir);
        const db = new DatabaseSync(join(dir, "library.sqlite"), { readOnly: true });
        try {
          const course = COURSES[0]!;
          const terms = q.words.map((w) => VOCAB[w]!);
          // Each full hit has one short passage. The last file lacks only
          // "the", so filtering function words too early would include it.
          const expected = new Map<string, SearchResult["items"][number]>();
          for (const [i, count] of [...counts, 0].entries()) {
            const text = (count ? "The " : "") + terms.join(" ") + (" " + terms[0]).repeat(count);
            const saved = save(store, `https://canvas.example.edu/full/${i}`, `source ${i}`, course);
            store.recordExtraction(saved.versionId, draftOf(text), "2026-12-08");
            const doc = store.getDocument(saved.documentId)!;
            const read = store.selectedRead(doc.id)!;
            const passage = read.passages[0]!;
            expected.set(doc.id, {
              ref: { courseId: course.id, documentId: doc.id, versionId: saved.versionId,
                textReadId: read.textReadId, passageId: passage.passageId },
              title: doc.documentTitle, preview: text, location: passage.location,
              firstSaved: doc.firstSaved ?? "", lastConfirmed: doc.lastConfirmed ?? "",
            });
          }
          // Independent pre-fallback ordering on this single-course corpus.
          const literal = ["the", ...terms].map((word) => `"${word}"`).join(" ");
          const rows = db.prepare(`SELECT document_id FROM ${WORD_INDEX_TABLE}
            WHERE ${WORD_INDEX_TABLE} MATCH ? ORDER BY rank, document_id LIMIT ?`)
            .all(literal, limit) as { document_id: string }[];
          expect(rows).toHaveLength(Math.min(limit, counts.length));
          expect(searchCourse(store, { courseId: course.id, query: `the ${q.text}`, limit })).toEqual({
            status: "ok", mode: "keyword", items: rows.map((row) => expected.get(row.document_id)),
          });
        } finally {
          db.close();
          store.close();
        }
      }),
      runs(40),
    );
  }, TIMEOUT);

  it(
    "finds current full hits or, only if none exist, partial hits with exact fetchable refs",
    () => {
      fc.assert(
        fc.property(corpus, moves, query, fc.integer({ min: 1, max: 4 }), (docsSpec, moveSpec, q, limit) => {
          const dir = libraryDir();
          let store = openStore(dir);
          try {
            const history: Array<{ documentId: string; passage: Omit<EvidenceRef, "courseId">; text: string }> = [];
            const docs = docsSpec.map((spec, i) => {
              const course = spec.course === null ? null : (COURSES[spec.course] ?? null);
              const saved = save(store, `https://canvas.example.edu/p/${i}`, `original ${i}`, course);
              for (const read of spec.reads) {
                store.recordExtraction(saved.versionId, draft(read), "2026-12-08");
                const selected = store.selectedRead(saved.documentId);
                expect(selected?.passages.map((p) => p.text)).toEqual(read.map((p) => p.text));
                for (const p of selected?.passages ?? []) {
                  history.push({
                    documentId: saved.documentId,
                    passage: {
                      documentId: saved.documentId,
                      versionId: saved.versionId,
                      textReadId: selected!.textReadId,
                      passageId: p.passageId,
                    },
                    text: p.text,
                  });
                }
              }
              const latest = spec.reads.at(-1) ?? [];
              return {
                documentId: saved.documentId,
                versionId: saved.versionId,
                course: course?.id ?? null,
                latest,
                tokens: new Set(latest.flatMap((p) => p.words)),
              };
            });
            // Inbox → course, course A → B and unfile, in generated order.
            for (const move of moveSpec) {
              const doc = docs[move.doc % docs.length]!;
              const course = move.course === null ? null : (COURSES[move.course] ?? null);
              setCourse(store, doc.documentId, course);
              doc.course = course?.id ?? null;
            }

            const before = snapshot(dir, store, docs.map((d) => d.versionId));
            // An index that also returns stale and unknown rows must not change results.
            const stale: LibraryStore = {
              ...store,
              matchWordIndex: (...args) => {
                const found = store.matchWordIndex(...args);
                if (found.status !== "ok") return found;
                return {
                  status: "ok",
                  matches: [
                    ...found.matches,
                    ...docs.map((d) => ({
                      documentId: d.documentId,
                      versionId: d.versionId,
                      textReadId: "stale",
                      passageId: "stale",
                      firstMatch: 0,
                    })),
                    {
                      documentId: "ghost", versionId: "ghost", textReadId: "ghost",
                      passageId: "ghost", firstMatch: 0,
                    },
                  ],
                };
              },
            };

            const results: SearchResult[] = [];
            for (const course of COURSES) {
              // VOCAB contains only content words. A partial result must
              // never supplement a full hit in the same course.
              const eligible = docs.filter((d) => d.course === course.id);
              const full = eligible.filter((d) => q.words.every((w) => d.tokens.has(w)));
              const matching = full.length ? full : eligible.filter((d) => q.words.some((w) => d.tokens.has(w)));
              const expected = matching.map((d) => d.documentId).sort();
              const result = searchCourse(stale, { courseId: course.id, query: q.text, limit: 50 });
              results.push(result);
              expect(result.status).toBe("ok");
              expect(result.mode).toBe("keyword");
              expect(result.items.map((h) => h.ref.documentId).sort()).toEqual(expected);
              const coverage = result.items.map((hit) => {
                const doc = matching.find((d) => d.documentId === hit.ref.documentId)!;
                return q.words.filter((word) => doc.tokens.has(word)).length;
              });
              expect(coverage).toEqual([...coverage].sort((a, b) => b - a));
              expect(searchCourse(store, { courseId: course.id, query: q.text, limit: 50 })).toEqual(result);
              expect(searchCourse(store, { courseId: course.id, query: q.text, limit }).items).toEqual(
                result.items.slice(0, limit),
              );

              for (const hit of result.items) {
                const doc = docs.find((d) => d.documentId === hit.ref.documentId)!;
                const found = store.findPassage(hit.ref);
                expect(found).not.toBeNull();
                const text = found!.text;
                // The representative passage has the most distinct query words.
                const count = (p: GenPassage) => new Set(p.words.filter((w) => q.words.includes(w))).size;
                const own = doc.latest.find((p) => p.text === text)!;
                expect(count(own)).toBeGreaterThan(0);
                expect(count(own)).toBe(Math.max(...doc.latest.map(count)));
                expect(hit.ref.courseId).toBe(course.id);
                expect(hit.location).toEqual(found!.location);
                expect(Array.from(hit.preview).length).toBeLessThanOrEqual(PREVIEW_MAX_CODE_POINTS);
                expect(text).toContain(hit.preview);
                if (Array.from(text).length <= PREVIEW_MAX_CODE_POINTS) expect(hit.preview).toBe(text);
                expect(fetchPassages(store, { courseId: course.id, refs: [hit.ref] }).items[0]?.quote).toBe(text);
              }

              // Every earlier successful read stays fetchable while the
              // document is in the course; any other reference is missing.
              const refs = history.map((h) => ({ ...h.passage, courseId: course.id }));
              const fetched = fetchPassages(store, { courseId: course.id, refs: refs.slice(0, 50) });
              const inCourse = history
                .slice(0, 50)
                .filter((h) => docs.find((d) => d.documentId === h.documentId)?.course === course.id);
              expect(fetched.items.map((item) => item.quote)).toEqual(inCourse.map((h) => h.text));
              expect(fetched.items.length + fetched.missing.length).toBe(Math.min(refs.length, 50));
            }
            expect(snapshot(dir, store, docs.map((d) => d.versionId))).toEqual(before);

            // Restart: the same library answers the same way.
            store.close();
            store = openStore(dir);
            COURSES.forEach((course, i) => {
              expect(searchCourse(store, { courseId: course.id, query: q.text, limit: 50 })).toEqual(results[i]);
            });
          } finally {
            store.close();
          }
        }),
        runs(40),
      );
    },
    TIMEOUT,
  );
});

describe("property: read history and exact references", () => {
  const step = fc.record({
    status: fc.constantFrom<TextReadStatus>("success", "success", "failed", "partial", "unsupported"),
    passages: successRead,
    nextDay: fc.boolean(),
  });

  it(
    "selects the latest successful read, same day included, and keeps each success fetchable by its exact ref",
    () => {
      fc.assert(
        fc.property(fc.array(step, { minLength: 1, maxLength: 8 }), courseChoice, (steps, choice) => {
          const course = COURSES[choice ?? 0]!;
          const other = COURSES.find((c) => c.id !== course.id)!;
          const dir = libraryDir();
          let store = openStore(dir);
          try {
            const saved = save(store, "https://canvas.example.edu/syllabus", "syllabus", course);
            let day = 1;
            let latest: string | null = null;
            const kept: Array<{ ref: EvidenceRef; text: string }> = [];
            for (const s of steps) {
              if (s.nextDay) day += 1;
              store.recordExtraction(saved.versionId, draft(s.passages, s.status), `2026-12-${String(day).padStart(2, "0")}`);
              const selected = store.selectedRead(saved.documentId);
              if (s.status === "success") {
                expect(selected).not.toBeNull();
                expect(selected!.textReadId).not.toBe(latest);
                latest = selected!.textReadId;
                for (const p of selected!.passages) {
                  kept.push({
                    ref: { courseId: course.id, documentId: saved.documentId, versionId: saved.versionId, textReadId: latest, passageId: p.passageId },
                    text: p.text,
                  });
                }
              } else {
                // A later failed, partial or unsupported read never replaces it.
                expect(selected?.textReadId ?? null).toBe(latest);
              }
            }

            const check = () => {
              expect(store.selectedRead(saved.documentId)?.textReadId ?? null).toBe(latest);
              const refs = kept.slice(0, 50).map((k) => k.ref);
              expect(fetchPassages(store, { courseId: course.id, refs })).toEqual({
                items: kept.slice(0, 50).map((k) => ({
                  ref: k.ref,
                  quote: k.text,
                  location: expect.anything(),
                  complete: true,
                  returnedRange: { start: 0, end: Array.from(k.text).length },
                  totalCharacters: Array.from(k.text).length,
                })),
                missing: [],
              });
              // Foreign course, unknown passage, or a passage paired with
              // another read: all the same `missing` answer.
              const reads = [...new Set(kept.map((k) => k.ref.textReadId))];
              const broken = kept.slice(0, 10).flatMap((k) => [
                { ...k.ref, courseId: other.id },
                { ...k.ref, passageId: `${k.ref.passageId}-x` },
                ...reads.filter((r) => r !== k.ref.textReadId).slice(0, 1).map((r) => ({ ...k.ref, textReadId: r })),
              ]);
              expect(fetchPassages(store, { courseId: course.id, refs: broken.slice(0, 50) })).toEqual({
                items: [],
                missing: broken.slice(0, 50),
              });
            };
            check();
            store.close();
            store = openStore(dir);
            check();
          } finally {
            store.close();
          }
        }),
        runs(40),
      );
    },
    TIMEOUT,
  );
});

describe("property: index and query agree on words", () => {
  let shared: LibraryStore;
  let counter = 0;
  beforeAll(() => {
    shared = openStore(libraryDir());
  });
  afterAll(() => shared.close());

  // Course text in several scripts, with accents, digits and punctuation.
  const letters = fc.constantFrom(
    ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZéèêëàâäîïôöùûüçñåøÉÀÖÜÇ0123456789αβγδΣΩжзийКЛМ课程考试实验報告",
    "\u017f", "\u03c2", "\u0438\u0306", "\u03bf\u0301", "\u13a0",
  );
  const word = fc.array(letters, { minLength: 1, maxLength: 10 }).map((chars) => chars.join(""));
  const text = fc
    .array(fc.tuple(word, fc.constantFrom(...SEPARATORS, "'", "/", "—", "…")), { minLength: 1, maxLength: 30 })
    .map((parts) => parts.map(([w, sep]) => w + sep).join(""));

  it("finds a document by any word that query parsing takes from its own text", () => {
    fc.assert(
      fc.property(text, (body) => {
        counter += 1;
        const course: Course = { id: `course-${counter}`, title: `Course ${counter}` };
        const saved = save(shared, `https://canvas.example.edu/w/${counter}`, `w ${counter}`, course);
        shared.recordExtraction(saved.versionId, { status: "success", text: body, reason: null }, "2026-12-08");
        for (const w of queryWords(body)) {
          const ids = searchCourse(shared, { courseId: course.id, query: w }).items.map((h) => h.ref.documentId);
          expect(ids).toEqual([saved.documentId]);
        }
      }),
      runs(60),
    );
  }, TIMEOUT);
});

describe("property: long quotes", () => {
  let shared: LibraryStore;
  let counter = 0;
  beforeAll(() => {
    shared = openStore(libraryDir());
  });
  afterAll(() => shared.close());

  const length = fc.oneof(
    fc.integer({ min: 1, max: 60 }),
    fc.integer({ min: QUOTE_MAX_CODE_POINTS - 10, max: QUOTE_MAX_CODE_POINTS + 10 }),
    fc.integer({ min: QUOTE_MAX_CODE_POINTS + 11, max: 9_500 }),
  );
  const pattern = fc
    .array(fc.constantFrom("a", "é", "😀", "中", " ", "\n", "é"), { minLength: 1, maxLength: 12 })
    .filter((chars) => chars.some((c) => c.trim() !== ""));

  it("cuts at 8,000 code points on a code-point boundary and discloses it", () => {
    fc.assert(
      fc.property(length, pattern, (size, chars) => {
        const points = Array.from(chars.join(""));
        const all = Array.from({ length: size }, (_, i) => points[i % points.length]!);
        const body = all.join("");
        counter += 1;
        const course: Course = { id: "info-5940", title: "INFO 5940" };
        const saved = save(shared, `https://canvas.example.edu/q/${counter}`, `q ${counter}`, course);
        shared.recordExtraction(saved.versionId, draftOf(body), "2026-12-08");
        const read = shared.selectedRead(saved.documentId)!;
        const ref = { courseId: course.id, documentId: read.documentId, versionId: read.versionId, textReadId: read.textReadId, passageId: read.passages[0]!.passageId };
        const [item] = fetchPassages(shared, { courseId: course.id, refs: [ref] }).items;
        const end = Math.min(size, QUOTE_MAX_CODE_POINTS);
        expect(item).toEqual({
          ref,
          quote: all.slice(0, end).join(""),
          location: { kind: "page", page: 1 },
          complete: size <= QUOTE_MAX_CODE_POINTS,
          returnedRange: { start: 0, end },
          totalCharacters: size,
        });
        expect(item!.quote.isWellFormed()).toBe(true);
      }),
      runs(40),
    );
  }, TIMEOUT);
});

function draftOf(body: string) {
  return { status: "success" as const, text: body, reason: null, passages: [{ text: body, location: { kind: "page" as const, page: 1 } }] };
}
