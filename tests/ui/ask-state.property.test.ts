// Step 9: Ask state properties (screen rule 6, PBT-03). Random sequences of
// ask, switch course, typing, answer, error, and late answers. After every
// step:
// - an answer or error whose course or request id does not match that
//   course's waiting question changes nothing,
// - an event for one course never changes another course's entry, and
// - switching courses changes no entry, so every draft survives it.
// Seed from FAST_CHECK_SEED, like the other property tests.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  askReducer,
  courseAsk,
  emptyAsk,
  type AskEvent,
  type AskState,
} from "../../src/ui/ask-state.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261205);
console.log(`fast-check seed ${seed}`);

const COURSES = ["info-5940", "hist-2000", "econ-1110"] as const;

type Answer = { text: string };

// A step names a course and what happens; request ids are filled in while
// the sequence runs, so "late" steps can reuse an id that is no longer current.
type Step =
  | { kind: "switch"; course: number }
  | { kind: "type"; course: number; text: string }
  | { kind: "ask"; course: number }
  | { kind: "answer"; course: number; pick: number }
  | { kind: "error"; course: number; pick: number }
  | { kind: "late"; course: number; pick: number };

const course = fc.integer({ min: 0, max: COURSES.length - 1 });
const pick = fc.nat({ max: 50 });
// Asks and late answers are weighted up so questions are often waiting when
// an answer, an error or a late answer arrives.
const step: fc.Arbitrary<Step> = fc.oneof(
  {
    arbitrary: fc.record({ kind: fc.constant("switch" as const), course }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant("type" as const),
      course,
      text: fc.string({ maxLength: 12 }),
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({ kind: fc.constant("ask" as const), course }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant("answer" as const),
      course,
      pick,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({ kind: fc.constant("error" as const), course, pick }),
    weight: 1,
  },
  {
    arbitrary: fc.record({ kind: fc.constant("late" as const), course, pick }),
    weight: 4,
  },
);

describe("Ask state properties (rule 6)", () => {
  it("applies only matching answers and keeps every other course and draft unchanged", () => {
    fc.assert(
      fc.property(
        fc.array(step, { minLength: 1, maxLength: 80, size: "max" }),
        (steps) => {
          let state: AskState<Answer> = emptyAsk<Answer>();
          const issued: Array<{ courseId: string; requestId: string }> = [];
          let next = 0;

          const events = (s: Step, courseId: string): AskEvent<Answer>[] => {
            if (s.kind === "switch") return [{ type: "switch", courseId }];
            if (s.kind === "type")
              return [{ type: "type", courseId, text: s.text }];
            if (s.kind === "ask") {
              next += 1;
              // An empty box gets a question first; the blank case is an example test.
              const typed: AskEvent<Answer>[] =
                courseAsk(state, courseId).draft.trim() === ""
                  ? [{ type: "type", courseId, text: `Question ${next}` }]
                  : [];
              return [
                ...typed,
                { type: "ask", courseId, requestId: `r${next}` },
              ];
            }
            {
              // "answer" and "error" answer the course's waiting question when
              // there is one; "late" uses any id ever issued, for any course.
              const waiting = courseAsk(state, courseId).pending?.requestId;
              const old =
                issued.length > 0
                  ? issued[s.pick % issued.length].requestId
                  : "never-issued";
              const requestId =
                s.kind === "late" || waiting === undefined ? old : waiting;
              return [
                s.kind === "error"
                  ? { type: "error", courseId, requestId, message: "failed" }
                  : {
                      type: "answer",
                      courseId,
                      requestId,
                      answer: { text: requestId },
                    },
              ];
            }
          };

          for (const s of steps) {
            const courseId = COURSES[s.course];
            for (const event of events(s, courseId)) {
              const before = state;
              state = askReducer(state, event);
              if (event.type === "ask" && state !== before)
                issued.push({ courseId, requestId: event.requestId });

              // No other course's entry changes.
              for (const other of COURSES) {
                if (other !== courseId)
                  expect(courseAsk(state, other)).toBe(
                    courseAsk(before, other),
                  );
              }
              // A switch changes no entry, so drafts survive it.
              if (event.type === "switch") {
                for (const each of COURSES)
                  expect(courseAsk(state, each)).toBe(courseAsk(before, each));
                expect(state.current).toBe(courseId);
              }
              // An answer or error that does not match the waiting question
              // changes nothing at all.
              if (event.type === "answer" || event.type === "error") {
                const waiting = courseAsk(before, courseId).pending?.requestId;
                if (waiting !== event.requestId) expect(state).toBe(before);
                else {
                  expect(courseAsk(state, courseId).pending).toBeNull();
                  expect(courseAsk(state, courseId).asked).toBe(
                    courseAsk(before, courseId).pending?.question,
                  );
                }
              }
              // The draft changes only by typing, asking, or an error refilling it.
              if (event.type === "answer") {
                expect(courseAsk(state, courseId).draft).toBe(
                  courseAsk(before, courseId).draft,
                );
              }
              // Only the course's own latest question can be waiting.
              const pending = courseAsk(state, courseId).pending;
              if (pending) {
                const latest = [...issued]
                  .reverse()
                  .find((entry) => entry.courseId === courseId);
                expect(pending.requestId).toBe(latest?.requestId);
              }
            }
          }
        },
      ),
      { seed, numRuns: 300 },
    );
  });
});
