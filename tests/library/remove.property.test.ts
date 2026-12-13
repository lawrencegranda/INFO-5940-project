import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Course } from "../../src/library/domain.ts";
import { tempStore } from "./helpers.ts";

// Follow-up plan Step 1, PBT-03: removing any subset of saved documents leaves
// exactly the others readable, with their bytes, text and word-index hits.

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261213);
console.log(`fast-check seed ${seed}`);

const courses: Array<Course | null> = [
  null,
  { id: "info-5940", title: "INFO 5940" },
  { id: "cs-4780", title: "CS 4780" },
];

describe("property: removal leaves exactly the other documents", () => {
  it("keeps every document that was not removed readable", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ course: fc.integer({ min: 0, max: 2 }), remove: fc.boolean() }),
          { minLength: 1, maxLength: 8 },
        ),
        (plan) => {
          const { store, cleanup } = tempStore();
          try {
            const saved = plan.map((entry, n) => {
              const word = `marker${n}`;
              const result = store.save({
                place: { kind: "web", address: `https://example.edu/file-${n}` },
                bytes: Buffer.from(`file ${n}`),
                course: courses[entry.course],
                failureReason: null,
                day: "2026-12-13",
              });
              if (!result.stored) throw new Error("Expected a save.");
              store.recordExtraction(
                result.versionId,
                { status: "success", text: `shared ${word}`, reason: null },
                "2026-12-13",
              );
              store.refreshWordIndex(result.documentId);
              return { ...entry, ...result, word, n };
            });
            for (const entry of saved) {
              if (entry.remove) expect(store.removeDocument(entry.documentId)).toBe(true);
            }
            const kept = saved.filter((entry) => !entry.remove);
            const listed = [
              ...store.listInbox(),
              ...store.listCourses().flatMap((course) => store.listCourseDocuments(course.id)),
            ].map((document) => document.id);
            expect(listed.sort()).toEqual(kept.map((entry) => entry.documentId).sort());
            for (const entry of saved) {
              const course = courses[entry.course];
              if (entry.remove) {
                expect(store.getDocument(entry.documentId)).toBeNull();
                expect(store.openBytes(entry.versionId)).toBeNull();
                expect(store.removeDocument(entry.documentId)).toBe(false);
                continue;
              }
              expect(Buffer.from(store.openBytes(entry.versionId) ?? []).toString()).toBe(`file ${entry.n}`);
              expect(store.searchableText(entry.documentId)).toBe(`shared ${entry.word}`);
              if (course) {
                const found = store.matchWordIndex(course.id, [entry.word]);
                expect(found.status).toBe("ok");
                if (found.status === "ok") {
                  expect(found.matches.map((match) => match.documentId)).toEqual([entry.documentId]);
                }
              }
            }
            for (const course of courses) {
              if (!course) continue;
              const found = store.matchWordIndex(course.id, ["shared"]);
              expect(found.status).toBe("ok");
              if (found.status === "ok") {
                const expected = kept
                  .filter((entry) => courses[entry.course]?.id === course.id)
                  .map((entry) => entry.documentId)
                  .sort();
                expect(found.matches.map((match) => match.documentId).sort()).toEqual(expected);
              }
            }
          } finally {
            cleanup();
          }
        },
      ),
      { seed, numRuns: 40 },
    );
  });
});
