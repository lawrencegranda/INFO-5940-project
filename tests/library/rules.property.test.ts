import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { MemoryRow, SemanticScore } from "../../src/library/domain.ts";
import {
  applySave,
  decideSameDocument,
  latestSearchableText,
  visibleInCourse,
} from "../../src/library/rules.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261205);
console.log(`fast-check seed ${seed}`);

const bytes = fc.uint8Array({ minLength: 1, maxLength: 24 });
const address = fc.webUrl();
const dayNumber = fc.integer({ min: 1, max: 28 });
const courseId = fc.uuid();

describe("property: save and version rules", () => {
  it("keeps one version when the same bytes arrive again", () => {
    fc.assert(
      fc.property(bytes, address, dayNumber, (body, url, day) => {
        const hash = Buffer.from(body).toString("hex");
        const first = `2026-01-${String(day).padStart(2, "0")}`;
        const second = `2026-02-${String(day).padStart(2, "0")}`;
        const saved = applySave(
          applySave([], incoming(hash, `web:${url}`, first, "v1", "d1")),
          {
            ...incoming(hash, `web:${url}`, second, "v2", "d2"),
          },
        );
        expect(saved).toHaveLength(1);
        expect(saved[0]?.firstSaved).toBe(first);
        expect(saved[0]?.lastConfirmed).toBe(second);
      }),
      { seed, numRuns: 50 },
    );
  });

  it("keeps the older bytes when the address changes", () => {
    fc.assert(
      fc.property(bytes, bytes, address, dayNumber, (left, right, url, day) => {
        fc.pre(
          Buffer.from(left).toString("hex") !==
            Buffer.from(right).toString("hex"),
        );
        const place = `web:${url}`;
        const saved = applySave(
          applySave(
            [],
            incoming(
              Buffer.from(left).toString("hex"),
              place,
              "2026-01-02",
              "v1",
              "d1",
            ),
          ),
          incoming(
            Buffer.from(right).toString("hex"),
            place,
            `2026-03-${String(day).padStart(2, "0")}`,
            "v2",
            "d2",
          ),
        );
        expect(saved).toHaveLength(2);
        expect(
          saved.some((row) => row.hash === Buffer.from(left).toString("hex")),
        ).toBe(true);
      }),
      { seed, numRuns: 50 },
    );
  });
});

describe("property: search, course boundary, and thresholds", () => {
  it("search follows the latest successful text read", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            status: fc.constantFrom("success", "failed", "partial"),
            text: fc.string({ maxLength: 20 }),
          }),
          {
            minLength: 1,
            maxLength: 6,
          },
        ),
        (reads) => {
          const latest = latestSearchableText(reads);
          const successes = reads.filter((read) => read.status === "success");
          expect(latest).toBe(successes.at(-1)?.text ?? null);
        },
      ),
      { seed, numRuns: 50 },
    );
  });

  it("holds the course boundary", () => {
    fc.assert(
      fc.property(
        courseId,
        courseId,
        fc.option(courseId, { nil: null }),
        (requested, other, filed) => {
          const visible = visibleInCourse(filed, requested);
          if (filed === null) {
            expect(visible).toBe(false);
          } else {
            expect(visible).toBe(filed === requested);
          }
          expect(visibleInCourse(other, requested)).toBe(other === requested);
        },
      ),
      { seed, numRuns: 50 },
    );
  });

  it("uses both thresholds before a merge", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.boolean(),
        fc.constantFrom<SemanticScore["kind"]>(
          "missing",
          "unconfident",
          "score",
        ),
        (
          overlap,
          semantic,
          literalThreshold,
          semanticThreshold,
          sameCourse,
          semanticKind,
        ) => {
          const decision = decideSameDocument({
            sameCourse,
            overlap,
            semantic:
              semanticKind === "score"
                ? { kind: "score", value: semantic }
                : { kind: semanticKind },
            thresholds: {
              literal: literalThreshold,
              semantic: semanticThreshold,
            },
          });
          if (!sameCourse || overlap < literalThreshold) {
            expect(decision.kind).toBe("separate");
          } else if (semanticKind !== "score") {
            expect(decision.kind).toBe("flag");
          } else if (semantic >= semanticThreshold) {
            expect(decision.kind).toBe("merge");
          } else {
            expect(decision.kind).toBe("separate");
          }
        },
      ),
      { seed, numRuns: 80 },
    );
  });
});

function incoming(
  hash: string,
  placeKey: string,
  day: string,
  versionId: string,
  documentId: string,
): MemoryRow & {
  hash: string;
  placeKey: string;
  day: string;
  versionId: string;
  documentId: string;
} {
  return {
    hash,
    placeKey,
    day,
    versionId,
    documentId,
    firstSaved: day,
    lastConfirmed: day,
    current: true,
  };
}
