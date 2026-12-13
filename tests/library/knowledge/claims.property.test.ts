import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { PassageDraft } from "../../../src/library/domain.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import { draftFacts, findDates, ruleFacts } from "../../../src/library/knowledge/claims.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261207);
console.log(`fast-check seed ${seed}`);

const DATES = ["2026-11-20", "November 22, 2026", "Dec 11", "2026-02-30", "soon"];
const ITEMS = ["Assignment 2", "HW 3", "Midterm", "Final project", ""];

const sentenceArbitrary = fc
  .tuple(fc.constantFrom(...ITEMS), fc.constantFrom("is due", "was moved to", "is in"), fc.constantFrom(...DATES))
  .map(([item, verb, date]) => `${item} ${verb} ${date}.`);

const passagesArbitrary = fc
  .array(fc.array(sentenceArbitrary, { minLength: 1, maxLength: 3 }), { minLength: 1, maxLength: 4 })
  .map((groups) => {
    let start = 0;
    return groups.map((sentences): PassageDraft => {
      const text = `${sentences.join(" ")}\n`;
      const passage: PassageDraft = { text, location: { kind: "range", start, end: start + text.length } };
      start += text.length;
      return passage;
    });
  });

// Well-formed and malformed model facts, with passage ids in and out of range.
const modelFactArbitrary = fc.oneof(
  fc.record({
    subject: fc.constantFrom(...ITEMS),
    kind: fc.constantFrom("deadline", "exam-date", "exam-place", "topic"),
    value: fc.oneof(fc.constantFrom(...DATES), fc.string()),
    replaces: fc.option(fc.constantFrom(...DATES), { nil: null }),
    passageId: fc.oneof(fc.constantFrom("0", "1", "2", "9", "-1", "x"), fc.string()),
  }),
  fc.anything(),
);

const settings = { seed, numRuns: 200 };

function normal(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

describe("course fact properties", () => {
  it("never keeps a model fact whose passage or values are not in the document", async () => {
    await fc.assert(
      fc.asyncProperty(passagesArbitrary, fc.array(modelFactArbitrary, { maxLength: 6 }), async (passages, answer) => {
        const result = await draftFacts(
          { courseId: "info-5940", passages, role: "unknown", capturedAt: "2026-11-19" },
          fakeGateway.ok({ facts: answer }),
        );
        for (const fact of result.facts) {
          expect(fact.passage).toBeGreaterThanOrEqual(0);
          expect(fact.passage).toBeLessThan(passages.length);
          const text = passages[fact.passage].text;
          if (fact.subject.endsWith(":exam-place")) {
            expect(normal(text)).toContain(normal(fact.value));
          } else {
            expect(findDates(text, 2026)).toContain(fact.value);
            if (fact.replaces) expect(findDates(text, 2026)).toContain(fact.replaces);
          }
        }
      }),
      settings,
    );
  });

  it("keeps every rule fact whatever the model answers", async () => {
    await fc.assert(
      fc.asyncProperty(
        passagesArbitrary,
        fc.oneof(
          fc.constant(fakeGateway.unavailable()),
          fc.constant(fakeGateway.invalidOutput()),
          fc.anything().map((data) => fakeGateway.ok(data)),
        ),
        async (passages, gateway) => {
          const input = { courseId: "info-5940", passages, role: "unknown" as const, capturedAt: "2026-11-19" };
          const withoutModel = await draftFacts(input, fakeGateway.unavailable());
          const withModel = await draftFacts(input, gateway);
          expect(withModel.facts).toEqual(expect.arrayContaining(withoutModel.facts));
          expect(withModel.facts.filter((fact) => fact.origin === "rule")).toEqual(withoutModel.facts);
        },
      ),
      settings,
    );
  });

  it("gives the same facts for the same passages and answer", async () => {
    await fc.assert(
      fc.asyncProperty(passagesArbitrary, fc.array(modelFactArbitrary, { maxLength: 6 }), async (passages, answer) => {
        const input = { courseId: "info-5940", passages, role: "unknown" as const, capturedAt: "2026-11-19" };
        const first = await draftFacts(input, fakeGateway.ok({ facts: answer }));
        const second = await draftFacts(input, fakeGateway.ok({ facts: answer }));
        expect(second).toEqual(first);
      }),
      settings,
    );
  });
  // Step 9c: a date the sentence rules out is never a rule fact's value.
  it("never gives a rule fact the date that follows not", () => {
    const MONTH_NAMES = ["January", "March", "June", "October", "December"];
    const dateArbitrary = fc
      .tuple(fc.integer({ min: 0, max: 4 }), fc.integer({ min: 1, max: 28 }), fc.boolean())
      .map(([month, day, withYear]) => ({
        text: `${MONTH_NAMES[month]} ${day}${withYear ? ", 2027" : ""}`,
        month: [1, 3, 6, 10, 12][month],
        day,
      }));
    {
      fc.assert(
        fc.property(
          fc.constantFrom("Assignment 2", "HW 3", "Midterm", "Final project"),
          fc.constantFrom("not", "instead of", "rather than", "not due", "no longer due"),
          dateArbitrary,
          dateArbitrary,
          (item, negation, due, ruledOut) => {
            fc.pre(due.month !== ruledOut.month || due.day !== ruledOut.day);
            const text = `${item} is due ${due.text}, ${negation} ${ruledOut.text}.\n`;
            const ruled = `-${String(ruledOut.month).padStart(2, "0")}-${String(ruledOut.day).padStart(2, "0")}`;
            const wanted = `-${String(due.month).padStart(2, "0")}-${String(due.day).padStart(2, "0")}`;
            const facts = ruleFacts({ courseId: "info-5940", passages: [{ text, location: { kind: "range", start: 0, end: text.length } }], role: "unknown", capturedAt: "2026-11-19" });
            expect(facts).toHaveLength(1);
            expect(facts[0].value.endsWith(ruled)).toBe(false);
            expect(facts[0].value.endsWith(wanted)).toBe(true);
          },
        ),
        settings,
      );
    }
  });
});
