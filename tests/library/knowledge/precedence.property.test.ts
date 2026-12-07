import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Claim,
  type PrecedenceResult,
  precedenceView,
} from "../../../src/library/knowledge/precedence.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261207);
console.log(`fast-check seed ${seed}`);

const COURSES = ["info-5940", "cs-4780"];
const SUBJECTS = ["assignment-2:deadline", "final-exam:room", "project:length"];
const VALUES = ["a", "b", "c", "d"];

const claimArbitrary = fc.record({
  courseId: fc.constantFrom(...COURSES),
  subject: fc.constantFrom(...SUBJECTS),
  value: fc.constantFrom(...VALUES),
  role: fc.constantFrom("instructor", "student", "unknown") as fc.Arbitrary<Claim["role"]>,
  replaces: fc.option(fc.constantFrom(...VALUES), { nil: undefined }),
  capturedAt: fc.constantFrom("2026-11-01", "2026-11-15", "2026-12-01"),
});

const claimsArbitrary = fc
  .array(claimArbitrary, { maxLength: 12 })
  .map((drafts) =>
    drafts.map(
      (draft, index): Claim => ({
        ...draft,
        ...(draft.replaces === undefined ? { replaces: undefined } : {}),
        id: `claim-${index}`,
        source: { documentId: `doc-${index}`, versionId: `ver-${index}`, passage: 0 },
      }),
    ),
  );

function claimsIn(result: PrecedenceResult): Claim[] {
  return result.kind === "applies"
    ? [result.claim, ...result.agreeing, ...result.superseded, ...result.disagreements]
    : [...result.claims, ...result.superseded];
}

describe("precedence properties", () => {
  it("never shows a claim from another course", () => {
    fc.assert(
      fc.property(claimsArbitrary, (claims) => {
        for (const result of precedenceView("info-5940", claims)) {
          for (const shown of claimsIn(result)) expect(shown.courseId).toBe("info-5940");
        }
      }),
      { seed, numRuns: 300 },
    );
  });

  it("shows every claim of the course exactly once", () => {
    fc.assert(
      fc.property(claimsArbitrary, (claims) => {
        const shown = precedenceView("info-5940", claims).flatMap(claimsIn).map((c) => c.id).sort();
        const expected = claims.filter((c) => c.courseId === "info-5940").map((c) => c.id).sort();
        expect(shown).toEqual(expected);
      }),
      { seed, numRuns: 300 },
    );
  });

  it("lets an instructor update replace only the claims of its own subject", () => {
    fc.assert(
      fc.property(claimsArbitrary, claimArbitrary, (claims, extra) => {
        const update: Claim = {
          ...extra,
          courseId: "info-5940",
          subject: SUBJECTS[0],
          role: "instructor",
          replaces: "a",
          value: "b",
          id: "update",
          source: { documentId: "doc-update", versionId: "ver-update", passage: 0 },
        };
        const before = precedenceView("info-5940", claims).filter((r) => r.subject !== SUBJECTS[0]);
        const after = precedenceView("info-5940", [...claims, update]).filter(
          (r) => r.subject !== SUBJECTS[0],
        );
        expect(after).toEqual(before);
      }),
      { seed, numRuns: 300 },
    );
  });

  it("never lets a non-instructor claim apply or supersede when an instructor claim exists", () => {
    fc.assert(
      fc.property(claimsArbitrary, (claims) => {
        for (const result of precedenceView("info-5940", claims)) {
          const subjectClaims = claims.filter(
            (c) => c.courseId === "info-5940" && c.subject === result.subject,
          );
          const hasInstructor = subjectClaims.some((c) => c.role === "instructor");
          if (result.kind === "applies" && hasInstructor) expect(result.claim.role).toBe("instructor");
          for (const old of result.superseded) {
            const replacedByInstructor = subjectClaims.some(
              (c) => c.role === "instructor" && c.replaces === old.value && c.value !== old.value,
            );
            expect(replacedByInstructor).toBe(true);
          }
        }
      }),
      { seed, numRuns: 300 },
    );
  });

  it("keeps disagreeing claims with no established basis as a conflict with every source", () => {
    fc.assert(
      fc.property(claimsArbitrary, (claims) => {
        const plain = claims.map((c) => ({ ...c, replaces: undefined }));
        for (const result of precedenceView("info-5940", plain)) {
          const subjectClaims = plain.filter(
            (c) => c.courseId === "info-5940" && c.subject === result.subject,
          );
          const instructorValues = new Set(
            subjectClaims.filter((c) => c.role === "instructor").map((c) => c.value),
          );
          const allValues = new Set(subjectClaims.map((c) => c.value));
          const unresolved =
            instructorValues.size > 1 || (instructorValues.size === 0 && allValues.size > 1);
          expect(result.kind).toBe(unresolved ? "conflict" : "applies");
          if (result.kind === "conflict") {
            for (const value of instructorValues.size > 0 ? instructorValues : allValues) {
              expect(result.claims.some((c) => c.value === value)).toBe(true);
            }
          }
        }
      }),
      { seed, numRuns: 300 },
    );
  });

  it("gives the same result for any input order", () => {
    fc.assert(
      fc.property(
        claimsArbitrary.chain((claims) =>
          fc.tuple(fc.constant(claims), fc.shuffledSubarray(claims, { minLength: claims.length })),
        ),
        ([claims, shuffled]) => {
          expect(precedenceView("info-5940", shuffled)).toEqual(precedenceView("info-5940", claims));
        },
      ),
      { seed, numRuns: 300 },
    );
  });
});
