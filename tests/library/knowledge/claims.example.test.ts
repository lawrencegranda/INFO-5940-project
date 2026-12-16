import { describe, expect, it } from "vitest";
import type { PassageDraft } from "../../../src/library/domain.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import {
  draftFacts,
  factSchema,
  type FactsInput,
  findDates,
  itemLabel,
  ruleFacts,
  subjectName,
} from "../../../src/library/knowledge/claims.ts";
import { precedenceView } from "../../../src/library/knowledge/precedence.ts";
import { tempStore } from "../helpers.ts";

function passages(...texts: string[]): PassageDraft[] {
  let start = 0;
  return texts.map((text) => {
    const passage: PassageDraft = {
      text,
      location: { kind: "range", start, end: start + text.length },
    };
    start += text.length;
    return passage;
  });
}

function input(...texts: string[]): FactsInput {
  return {
    courseId: "info-5940",
    passages: passages(...texts),
    role: "unknown",
    capturedAt: "2026-11-19",
  };
}

const syllabus = "Assignment 2 is due November 20, 2026.\n\n";
const announcement =
  "The final project deadline has been moved from November 20, 2026 to November 22, 2026.\n";
const exam = "The midterm is held in Statler Hall 185 on October 22.\n";

describe("dates and subject names", () => {
  it("reads ISO and month-name dates, with the capture year when none is given", () => {
    expect(findDates("Due 2026-12-11, or Dec. 12th, or Jan 3, 2027.", 2026)).toEqual([
      "2026-12-11",
      "2026-12-12",
      "2027-01-03",
    ]);
    expect(findDates("February 30 is not a day.", 2026)).toEqual([]);
  });

  it("gives one key for the same item written differently", () => {
    expect(subjectName("HW #3")).toBe("homework-3");
    expect(subjectName("Homework 3")).toBe("homework-3");
    expect(subjectName("Midterm Exam")).toBe("midterm");
    expect(subjectName("Final  Project")).toBe("final-project");
  });

  it("splits a digit that follows a letter, so a missing space is the same item", () => {
    expect(subjectName("HW8")).toBe("homework-8");
    expect(subjectName("HW 8")).toBe("homework-8");
    expect(subjectName("hw8")).toBe("homework-8");
    expect(subjectName("Quiz3")).toBe("quiz-3");
    expect(subjectName("Quiz 3")).toBe("quiz-3");
    expect(subjectName("Lab4")).toBe("lab-4");
    expect(subjectName("ps1")).toBe("problem-set-1");
  });

  it("collapses whitespace and control characters in a stored label", () => {
    // A heading with a newline would otherwise forge a line in a later summary,
    // and the key is derived from the label, so the two must agree.
    expect(itemLabel("HW 8\nteam")).toBe("HW 8 team");
    expect(itemLabel("  Final   project  ")).toBe("Final project");
    expect(itemLabel("Lab4\u0000is\there")).toBe("Lab4 is here");
  });

  it("refuses an unspaced quiz with no pairing cue, which the plan records as a known limit", async () => {
    // "quiz3" was a deadline before the split and "quiz-3" is an exam date
    // after it. On a page that writes "Quiz3" with no pairing cue the exam
    // grounding refuses the fact. Reclassifying quizzes is a separate change,
    // so this test exists to make the consequence visible rather than silent.
    const result = await draftFacts(
      input("Quiz3 November 6, 2026."),
      fakeGateway.ok({
        facts: [{ subject: "Quiz3", kind: "deadline", value: "2026-11-06", replaces: null, passageId: "0" }],
      }),
    );
    expect(result.facts.filter((fact) => fact.origin === "model")).toEqual([]);
  });

  it("does not split a letter that follows a digit", () => {
    expect(subjectName("homework-3b")).toBe("homework-3b");
    expect(subjectName("HW 3b")).toBe("homework-3b");
    expect(subjectName("discussion")).toBe("discussion");
    expect(subjectName("project-write-up")).toBe("project-write-up");
  });
});

describe("course facts without a model", () => {
  it("preserves rule facts outside the passages that fit the local model", async () => {
    const model = fakeGateway.ok({ facts: [] });
    const gateway = { ...model, fits: (request: Parameters<typeof model.generate>[0]) => request.passages.length <= 1 };
    const result = await draftFacts(input("Welcome to the course.", syllabus), gateway);
    expect(model.calls.map((call) => call.passages.map((passage) => passage.passageId))).toEqual([["0"], ["1"]]);
    expect(result.facts).toEqual([expect.objectContaining({ origin: "rule", passage: 1, value: "2026-11-20" })]);
    expect(result.error).toBeNull();
  });

  it("finds a deadline sentence with an item and a date, citing its passage", () => {
    expect(ruleFacts(input("Welcome to the course.\n", syllabus))).toEqual([
      {
        subject: "assignment-2:deadline",
        label: "Assignment 2",
        value: "2026-11-20",
        role: "unknown",
        passage: 1,
        capturedAt: "2026-11-19",
        origin: "rule",
      },
    ]);
  });

  it("records the earlier date when a sentence moves a deadline", () => {
    expect(ruleFacts(input(announcement))).toEqual([
      expect.objectContaining({
        subject: "final-project:deadline",
        value: "2026-11-22",
        replaces: "2026-11-20",
      }),
    ]);
  });

  it("names an exam date as exam-date and ignores sentences without an item or a date", () => {
    const facts = ruleFacts(
      input("The midterm was moved to Oct 24.\nThe reading is due soon.\nOffice hours moved to Friday.\n"),
    );
    expect(facts.map((fact) => [fact.subject, fact.value])).toEqual([
      ["midterm:exam-date", "2026-10-24"],
    ]);
  });

  it("passes the caller's role through and never reads it from the text", () => {
    const facts = ruleFacts({ ...input("Instructor note: HW 3 is due Dec 11.\n"), role: "student" });
    expect(facts).toEqual([expect.objectContaining({ subject: "homework-3:deadline", role: "student" })]);
  });
});

describe("course facts without a model: dates the sentence rules out (Step 9c)", () => {
  const facts = (text: string) =>
    ruleFacts(input(text)).map(({ subject, value, replaces }) => ({ subject, value, replaces }));

  it("never takes a date that follows not, and gives a date without a year the sentence's year", () => {
    expect(facts("Assignment 5 is due January 10, 2027, not January 8.\n")).toEqual([
      { subject: "assignment-5:deadline", value: "2027-01-10", replaces: undefined },
    ]);
  });

  it("rules out a date after instead of, rather than, or no longer", () => {
    expect(facts("HW 4 is due Dec 3 instead of Dec 1.\n")).toEqual([
      { subject: "homework-4:deadline", value: "2026-12-03", replaces: undefined },
    ]);
    expect(facts("Lab 2 is due on Oct 9 rather than Oct 7.\n")).toEqual([
      { subject: "lab-2:deadline", value: "2026-10-09", replaces: undefined },
    ]);
    expect(facts("Quiz 3 is no longer Nov 4; it is due Nov 6.\n")).toEqual([
      { subject: "quiz-3:exam-date", value: "2026-11-06", replaces: undefined },
    ]);
  });

  it("gives the earlier date in a moved sentence the year of the later one", () => {
    expect(facts("Assignment 5 was moved from January 8 to January 10, 2027.\n")).toEqual([
      { subject: "assignment-5:deadline", value: "2027-01-10", replaces: "2027-01-08" },
    ]);
  });

  it("picks the year closest to the dated date across a new year", () => {
    expect(facts("The final project was moved from December 28 to January 3, 2027.\n")).toEqual([
      { subject: "final-project:deadline", value: "2027-01-03", replaces: "2026-12-28" },
    ]);
  });

  it("gives no rule fact for two dates without a change word", () => {
    expect(facts("Homework 3 is due Oct 5 and Homework 4 is due Oct 12.\n")).toEqual([]);
  });

  it("keeps the save year when no date in the sentence has one", () => {
    expect(facts("Assignment 2 is due November 20, not November 18.\n")).toEqual([
      { subject: "assignment-2:deadline", value: "2026-11-20", replaces: undefined },
    ]);
  });
});

describe("course facts without a model: not due, and named items (Step 9d)", () => {
  const facts = (text: string) =>
    ruleFacts(input(text)).map(({ subject, value, replaces }) => ({ subject, value, replaces }));

  it("rules out a date after not due or no longer due", () => {
    expect(facts("Homework 3 is no longer due Oct 5.\n")).toEqual([]);
    expect(facts("Assignment 5 is not due January 8.\n")).toEqual([]);
    expect(facts("Quiz 3 will not be held on Nov 4 and is due Nov 6.\n")).toEqual([
      { subject: "quiz-3:exam-date", value: "2026-11-06", replaces: undefined },
    ]);
  });

  it("keeps the date in not due until", () => {
    expect(facts("Assignment 5 is not due until January 8.\n")).toEqual([
      { subject: "assignment-5:deadline", value: "2026-01-08", replaces: undefined },
    ]);
  });

  it("finds an item with one listed word before its number, as its own subject", () => {
    expect(
      facts(
        "Lab report 4 is due Dec 3.\nLab Report #5 due Dec 10.\nProject proposal 2 is due Dec 4.\nReading response 5 is due Dec 5.\nLab 4 is due Dec 1.\n",
      ),
    ).toEqual([
      { subject: "lab-report-4:deadline", value: "2026-12-03", replaces: undefined },
      { subject: "lab-report-5:deadline", value: "2026-12-10", replaces: undefined },
      { subject: "project-proposal-2:deadline", value: "2026-12-04", replaces: undefined },
      { subject: "reading-response-5:deadline", value: "2026-12-05", replaces: undefined },
      { subject: "lab-4:deadline", value: "2026-12-01", replaces: undefined },
    ]);
  });

  it("does not read an unlisted word before a number as an item", () => {
    expect(facts("Assignment worth 10 points is due Dec 3.\n")).toEqual([]);
  });
});

describe("course facts with the model", () => {
  it("asks the gateway in the course scope with numbered passages and keeps checked facts", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Midterm", kind: "exam-place", value: "Statler Hall 185", replaces: null, passageId: "0" },
        { subject: "Midterm", kind: "deadline", value: "2026-10-22", replaces: null, passageId: "0" },
      ],
    });
    const result = await draftFacts(input(exam), gateway);

    expect(gateway.calls).toHaveLength(1);
    expect(gateway.calls[0]).toMatchObject({
      scope: { kind: "course", courseId: "info-5940" },
      passages: [{ passageId: "0", text: exam }],
      schema: factSchema(["d1"]),
    });
    expect(result.error).toBeNull();
    expect(result.model).toBe("fake-model");
    expect(result.rejected).toEqual([]);
    expect(result.facts.map((fact) => [fact.subject, fact.value, fact.origin])).toEqual([
      ["midterm:exam-place", "Statler Hall 185", "model"],
      // The model said "deadline"; a midterm date is an exam date on both paths.
      ["midterm:exam-date", "2026-10-22", "model"],
    ]);
  });

  it("accepts a timestamp when the passage states that calendar day", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Problem Set 1", kind: "deadline", value: "2026-11-17T23:59:00Z", replaces: null, passageId: "0" },
      ],
    });
    const result = await draftFacts(
      input("Problem Set 1 is due 2026-11-17T23:59:00Z.\n"),
      gateway,
    );
    expect(result.rejected).toEqual([]);
    expect(result.facts).toEqual([
      expect.objectContaining({ subject: "problem-set-1:deadline", value: "2026-11-17", origin: "rule" }),
    ]);
  });

  it("does not turn a post date beside a quiz title into an exam date", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Quiz 1", kind: "exam-date", value: "2026-09-25", replaces: null, passageId: "0" },
        { subject: "Quiz 1", kind: "exam-date", value: "2026-09-27", replaces: null, passageId: "0" },
      ],
    });
    const result = await draftFacts(input("Quiz 1. Sep 25. Sep 27."), gateway);
    expect(result.facts).toEqual([]);
    expect(result.rejected.map((entry) => entry.reason)).toEqual([
      "The date 2026-09-25 is not tied to an exam in passage 0.",
      "The date 2026-09-27 is not tied to an exam in passage 0.",
    ]);
  });

  it("keeps a quiz date when the same sentence says it is due", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Quiz 1", kind: "deadline", value: "2026-09-25", replaces: null, passageId: "0" },
      ],
    });
    const result = await draftFacts(input("Quiz 1 is due Sep 25.\n"), gateway);
    expect(result.rejected).toEqual([]);
    expect(result.facts).toEqual([
      expect.objectContaining({ subject: "quiz-1:exam-date", value: "2026-09-25" }),
    ]);
  });

  it("rejects a model fact whose date is not in its passage and keeps the rest", async () => {
    // A wrong but well-formed answer that depends on the request.
    const gateway = fakeGateway.ok((req) => ({
      facts: [
        { subject: "Assignment 2", kind: "deadline", value: "2026-11-21", replaces: null, passageId: req.passages[0].passageId },
      ],
    }));
    const result = await draftFacts(input(syllabus), gateway);

    expect(result.rejected).toEqual([
      { fact: expect.objectContaining({ value: "2026-11-21" }), reason: "The date 2026-11-21 is not one of the dates read in passage 0." },
    ]);
    expect(result.facts).toEqual([expect.objectContaining({ value: "2026-11-20", origin: "rule" })]);
  });

  it("rejects a missing passage, a place not in the passage, an earlier date not in it, and a non-fact", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Assignment 2", kind: "deadline", value: "2026-11-20", replaces: null, passageId: "7" },
        { subject: "Midterm", kind: "exam-place", value: "Gates Hall G01", replaces: null, passageId: "0" },
        { subject: "Assignment 2", kind: "deadline", value: "2026-11-20", replaces: "2026-11-18", passageId: "1" },
        "Assignment 2 is due soon",
      ],
    });
    const result = await draftFacts(input(exam, syllabus), gateway);

    expect(result.rejected.map((entry) => entry.reason)).toEqual([
      "Passage 7 is not one of this document's passages.",
      '"Gates Hall G01" is not in passage 0.',
      'The earlier date "2026-11-18" is not in passage 1.',
      "The answer is not a fact.",
    ]);
  });

  it("keeps a model fact that repeats a rule fact once, as the rule fact", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Final project", kind: "deadline", value: "November 22, 2026", replaces: "November 20, 2026", passageId: "0" },
      ],
    });
    const result = await draftFacts(input(announcement), gateway);
    expect(result.facts).toEqual([
      expect.objectContaining({ subject: "final-project:deadline", value: "2026-11-22", origin: "rule" }),
    ]);
  });

  it("keeps the rule facts and records the error when the model is unavailable", async () => {
    const result = await draftFacts(input(syllabus), fakeGateway.unavailable());
    expect(result.facts).toEqual([expect.objectContaining({ subject: "assignment-2:deadline", origin: "rule" })]);
    expect(result.model).toBeNull();
    expect(result.error).toBe("The local model could not read all sections. Previously verified facts are kept.");
  });

  it("rejects the model draft, shows the error, and keeps the rule facts on invalid output", async () => {
    const result = await draftFacts(input(syllabus), fakeGateway.invalidOutput("not JSON"));
    expect(result.facts).toEqual([expect.objectContaining({ origin: "rule" })]);
    expect(result.model).toBeNull();
    expect(result.error).toBe(
      "The model's course facts could not be used: not JSON. Facts found without the model are kept.",
    );
  });

  it("treats an answer without a list of facts as unusable", async () => {
    const result = await draftFacts(input(syllabus), fakeGateway.ok({ facts: "none" }));
    expect(result.error).toContain("the answer has no list of facts");
    expect(result.facts).toEqual([expect.objectContaining({ origin: "rule" })]);
  });

  it("does not call the model when there are no passages", async () => {
    const gateway = fakeGateway.ok({ facts: [] });
    const result = await draftFacts(input(), gateway);
    expect(gateway.calls).toHaveLength(0);
    expect(result).toEqual({ facts: [], rejected: [], error: null, model: null });
  });
});

describe("course facts end to end", () => {
  it("drafts facts from a saved file's passages, saves them, and the precedence view uses them", async () => {
    const { store, cleanup } = tempStore();
    try {
      const course = { id: "info-5940", title: "INFO 5940" };
      const runner = createJobRunner(store, textExtractor);
      const ids: { documentId: string; versionId: string }[] = [];
      for (const [name, text] of [["syllabus.txt", syllabus], ["announcement.txt", announcement]]) {
        const saved = store.save({
          place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
          bytes: Buffer.from(text),
          course,
          failureReason: null,
          day: "2026-11-19",
        });
        if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
        await runner.schedule(saved.jobId);
        ids.push({ documentId: saved.documentId, versionId: saved.versionId });
      }

      for (const { documentId, versionId } of ids) {
        const drafted = await draftFacts(
          {
            courseId: course.id,
            passages: store.listCitablePassages(versionId),
            role: "instructor",
            capturedAt: "2026-11-19",
          },
          fakeGateway.unavailable(),
        );
        expect(store.saveFacts(documentId, versionId, drafted.facts, "2026-11-19")).toEqual({ saved: true });
      }

      const facts = store.listFacts(course.id);
      expect(facts.map((fact) => [fact.subject, fact.value, fact.quote.trim()])).toEqual(
        expect.arrayContaining([
          ["assignment-2:deadline", "2026-11-20", syllabus.trim()],
          ["final-project:deadline", "2026-11-22", announcement.trim()],
        ]),
      );
      // Different items never conflict; each one applies on its own.
      expect(precedenceView(course.id, facts).map((result) => result.kind)).toEqual([
        "applies",
        "applies",
      ]);
    } finally {
      cleanup();
    }
  });
});

describe("date formats and item names the rule path reads (fix/date-extraction)", () => {
  const facts = (text: string) =>
    ruleFacts(input(text)).map(({ subject, value }) => ({ subject, value }));

  it("reads day-first, ordinal-of, and month/day/year dates with a year", () => {
    expect(findDates("Due 23 Nov.", 2026)).toEqual(["2026-11-23"]);
    expect(findDates("Due 5 Sep.", 2026)).toEqual(["2026-09-05"]);
    expect(findDates("Due 5 September 2026.", 2026)).toEqual(["2026-09-05"]);
    expect(findDates("Due 2nd of November.", 2026)).toEqual(["2026-11-02"]);
    expect(findDates("Due 11/2/26.", 2026)).toEqual(["2026-11-02"]);
    expect(findDates("Due 11/2/2026.", 2026)).toEqual(["2026-11-02"]);
    // A bare fraction is not a date.
    expect(findDates("Worth 11/2 of the grade.", 2026)).toEqual([]);
    // A Gradescope due time is the calendar day, not a failed match.
    expect(findDates("Due 2026-11-17T23:59:00Z.", 2026)).toEqual(["2026-11-17"]);
    expect(findDates("Due 2026-11-17T23:59:00.000Z.", 2026)).toEqual(["2026-11-17"]);
  });

  it("reads a due line that follows the item's title", () => {
    expect(facts("Assignment 2\nDue Oct 1 by 11:59pm\n")).toEqual([
      { subject: "assignment-2:deadline", value: "2026-10-01" },
    ]);
    expect(facts("Assignment 2\nAssignment 3 is due Oct 8.\n")).toEqual([
      { subject: "assignment-3:deadline", value: "2026-10-08" },
    ]);
  });

  it("keeps a month abbreviation with a period inside its sentence", () => {
    expect(facts("Assignment 2 is due Nov. 4.\n")).toEqual([
      { subject: "assignment-2:deadline", value: "2026-11-04" },
    ]);
    expect(facts("Assignment 3 is due Oct. 7. Assignment 4 is due Oct. 14.\n")).toEqual([
      { subject: "assignment-3:deadline", value: "2026-10-07" },
      { subject: "assignment-4:deadline", value: "2026-10-14" },
    ]);
  });

  it("names an item by its ordinal word and takes the date a due word is nearest", () => {
    expect(
      facts("The first problem set will be handed out on Sep. 2 and due on Sep. 16.\n"),
    ).toEqual([{ subject: "problem-set-1:deadline", value: "2026-09-16" }]);
    expect(
      facts("The second problem set will be handed out on Sep. 16 and due on Sep. 30.\n"),
    ).toEqual([{ subject: "problem-set-2:deadline", value: "2026-09-30" }]);
  });

  it("reads an unnumbered item in prose with the word that names it", () => {
    expect(facts("The exploratory papers will be due on November 2.\n")).toEqual([
      { subject: "exploratory-paper:deadline", value: "2026-11-02" },
    ]);
    expect(facts("The final paper will be due December 15.\n")).toEqual([
      { subject: "final-paper:deadline", value: "2026-12-15" },
    ]);
    expect(facts("The roadmap document will be due November 16.\n")).toEqual([
      { subject: "roadmap-document:deadline", value: "2026-11-16" },
    ]);
    expect(facts("The papers are due November 2.\n")).toEqual([
      { subject: "paper:deadline", value: "2026-11-02" },
    ]);
  });

  it("normalizes an ordinal short form the same way as a number", () => {
    expect(facts("The first hw is due Nov 2.\n")).toEqual([
      { subject: "homework-1:deadline", value: "2026-11-02" },
    ]);
    expect(facts("The 2nd lab is due Nov 2.\n")).toEqual([
      { subject: "lab-2:deadline", value: "2026-11-02" },
    ]);
    expect(facts("The 1st problem set is due Sep 9.\n")).toEqual([
      { subject: "problem-set-1:deadline", value: "2026-09-09" },
    ]);
  });

  it("keeps the number after a named item, so two reports stay apart", () => {
    expect(facts("Paper 1 is due Nov 2.\n")).toEqual([
      { subject: "paper-1:deadline", value: "2026-11-02" },
    ]);
    expect(facts("Group report 1 is due Nov 2. Group report 2 is due Nov 9.\n")).toEqual([
      { subject: "group-report-1:deadline", value: "2026-11-02" },
      { subject: "group-report-2:deadline", value: "2026-11-09" },
    ]);
  });

  it("does not take a date's day as the item's number", () => {
    expect(facts("The report 2 Nov is due.\n")).toEqual([
      { subject: "report:deadline", value: "2026-11-02" },
    ]);
    expect(facts("The report 2/15/2026 is due.\n")).toEqual([
      { subject: "report:deadline", value: "2026-02-15" },
    ]);
  });

  it("names an ordinal item the same way whether the ordinal is a word or digits", () => {
    expect(facts("The 2nd group report is due Nov 9.\n")).toEqual([
      { subject: "group-report-2:deadline", value: "2026-11-09" },
    ]);
    expect(facts("The 1st exploratory paper is due Nov 2.\n")).toEqual([
      { subject: "exploratory-paper-1:deadline", value: "2026-11-02" },
    ]);
  });

  it("does not read ordinary words after a number as a month", () => {
    expect(facts("Assignment 1 may be due Friday.\n")).toEqual([]);
    expect(facts("Assignment 1 may at times be due on the same day.\n")).toEqual([]);
    expect(findDates("Assignment 1 may at least be partly graded.", 2026)).toEqual([]);
    expect(findDates("The quiz is worth 10 marks.", 2026)).toEqual([]);
    expect(findDates("The exam is on 2 May.", 2026)).toEqual(["2026-05-02"]);
    expect(findDates("The exam is on 2 May 2027.", 2026)).toEqual(["2027-05-02"]);
    // A day-first May date at a line break, or before a time, still reads.
    expect(findDates("Final exam 2 May\nLocation: TBA.", 2026)).toEqual(["2026-05-02"]);
    expect(findDates("Final exam 2 May at 10:00.", 2026)).toEqual(["2026-05-02"]);
  });

  it("still gives no fact when two dates both follow a due word", () => {
    expect(facts("Homework 3 is due Oct 5 and Homework 4 is due Oct 12.\n")).toEqual([]);
  });

  it("keeps the due date when a late date follows it", () => {
    expect(facts("Homework 8 is due 12 NOV (late date 13 NOV).\n")).toEqual([
      { subject: "homework-8:deadline", value: "2026-11-12", replaces: undefined },
    ]);
  });

  it("keeps the due copy when the same day was also posted", () => {
    expect(facts("Homework 1 posted Nov 16, due Nov 16.\n")).toEqual([
      { subject: "homework-1:deadline", value: "2026-11-16", replaces: undefined },
    ]);
  });

  it("borrows a title for a pure due fragment and a short move line", () => {
    expect(ruleFacts(input("Assignment 2:\nDue Oct 1 by 11:59pm\n"))).toEqual([
      expect.objectContaining({ subject: "assignment-2:deadline", value: "2026-10-01" }),
    ]);
    expect(ruleFacts(input("Assignment 2 (due Oct 1)\nMoved to Oct 8\n"))).toEqual([
      expect.objectContaining({ subject: "assignment-2:deadline", value: "2026-10-08" }),
    ]);
    expect(ruleFacts(input("Assignment 2\nRescheduled to Oct 8\n"))).toEqual([
      expect.objectContaining({ subject: "assignment-2:deadline", value: "2026-10-08" }),
    ]);
    expect(ruleFacts(input("Assignment 2\nChanged to Oct 8\n"))).toEqual([
      expect.objectContaining({ subject: "assignment-2:deadline", value: "2026-10-08" }),
    ]);
    expect(ruleFacts(input("The exam was moved to Oct 8\n"))).toEqual([]);
    expect(ruleFacts(input("See Assignment 2 for details\nDue Oct 1\n"))).toEqual([]);
    expect(ruleFacts(input("Assignment 2\nThe reading is due Oct 1.\n"))).toEqual([]);
    expect(ruleFacts(input("Due Oct 1\nDue Oct 8\n"))).toEqual([]);
  });
});

describe("exam-date grounding", () => {
  it("ties each exam in one sentence to its own date", async () => {
    const gateway = fakeGateway.ok({
      facts: [
        { subject: "Midterm", kind: "exam-date", value: "2026-10-22", replaces: null, passageId: "0" },
        { subject: "Final exam", kind: "exam-date", value: "2026-12-17", replaces: null, passageId: "0" },
      ],
    });
    const result = await draftFacts(
      input("The midterm is held on October 22 and the final exam is on December 17."),
      gateway,
    );
    expect(result.rejected).toEqual([]);
    expect(result.facts.map((fact) => [fact.subject, fact.value])).toEqual([
      ["midterm:exam-date", "2026-10-22"],
      ["final-exam:exam-date", "2026-12-17"],
    ]);
    const swapped = await draftFacts(
      input("Midterm due October 22 and final exam due December 17."),
      fakeGateway.ok({
        facts: [
          { subject: "Midterm", kind: "exam-date", value: "2026-12-17", replaces: null, passageId: "0" },
        ],
      }),
    );
    expect(swapped.facts).toEqual([]);
    expect(swapped.rejected[0]?.reason).toContain("not tied to an exam");
  });

  it("rejects posted metadata and quiz lines with no scheduling cue", async () => {
    const gateway = fakeGateway.ok({
      facts: [{ subject: "Quiz 1", kind: "exam-date", value: "2026-09-25", replaces: null, passageId: "0" }],
    });
    const posted = await draftFacts(input("Quiz 1: posted Sep 25."), gateway);
    expect(posted.facts).toEqual([]);
    expect(posted.rejected[0]?.reason).toContain("not tied to an exam");

    const noCue = await draftFacts(
      input("Quiz 1 Sep 25."),
      fakeGateway.ok({
        facts: [{ subject: "Quiz 1", kind: "exam-date", value: "2026-09-25", replaces: null, passageId: "0" }],
      }),
    );
    expect(noCue.facts).toEqual([]);
  });

  it("accepts a colon cue but not a time like 11:59", async () => {
    const gateway = fakeGateway.ok({
      facts: [{ subject: "Final exam", kind: "exam-date", value: "2026-12-17", replaces: null, passageId: "0" }],
    });
    const colon = await draftFacts(input("Final exam: December 17, 2:00 PM."), gateway);
    expect(colon.facts).toEqual([
      expect.objectContaining({ subject: "final-exam:exam-date", value: "2026-12-17" }),
    ]);
    const paren = await draftFacts(
      input("Midterm (October 22)."),
      fakeGateway.ok({
        facts: [{ subject: "Midterm", kind: "exam-date", value: "2026-10-22", replaces: null, passageId: "0" }],
      }),
    );
    expect(paren.facts).toEqual([
      expect.objectContaining({ subject: "midterm:exam-date", value: "2026-10-22" }),
    ]);
    const dashed = await draftFacts(
      input("Midterm — October 22."),
      fakeGateway.ok({
        facts: [{ subject: "Midterm", kind: "exam-date", value: "2026-10-22", replaces: null, passageId: "0" }],
      }),
    );
    expect(dashed.facts).toEqual([
      expect.objectContaining({ subject: "midterm:exam-date", value: "2026-10-22" }),
    ]);
    const piped = await draftFacts(
      input("Final Exam | December 17."),
      fakeGateway.ok({
        facts: [{ subject: "Final Exam", kind: "exam-date", value: "2026-12-17", replaces: null, passageId: "0" }],
      }),
    );
    expect(piped.facts).toEqual([
      expect.objectContaining({ subject: "final-exam:exam-date", value: "2026-12-17" }),
    ]);
    const separated = await draftFacts(input("Final Exam\nDecember 17."), gateway);
    expect(separated.facts).toEqual([]);
    const updated = await draftFacts(
      input("Quiz 1 updated to Sep 25."),
      fakeGateway.ok({
        facts: [{ subject: "Quiz 1", kind: "exam-date", value: "2026-09-25", replaces: null, passageId: "0" }],
      }),
    );
    expect(updated.facts).toEqual([
      expect.objectContaining({ subject: "quiz-1:exam-date", value: "2026-09-25" }),
    ]);
  });

  it("keeps the calendar day from a timestamp without shifting timezones", () => {
    expect(findDates("2026-11-18T04:59:00Z", 2026)).toEqual(["2026-11-18"]);
  });

  it("saves a date id and drops a guessed year", async () => {
    const passage = "Bring the packet on Nov 2.";
    const guessed = await draftFacts(
      input(passage),
      fakeGateway.ok({
        facts: [{ subject: "packet", kind: "deadline", value: "2023-11-02", replaces: null, passageId: "0" }],
      }),
    );
    expect(guessed.facts).toEqual([]);
    const chosen = await draftFacts(
      input(passage),
      fakeGateway.ok({
        facts: [{ subject: "packet", kind: "deadline", value: "d1", replaces: null, passageId: "0" }],
      }),
    );
    expect(chosen.facts).toEqual([
      expect.objectContaining({ value: "2026-11-02", origin: "model" }),
    ]);
    const written = await draftFacts(
      input("The talk is on Nov 2, 2023."),
      fakeGateway.ok({
        facts: [{ subject: "talk", kind: "deadline", value: "d1", replaces: null, passageId: "0" }],
      }),
    );
    expect(written.facts).toEqual([
      expect.objectContaining({ value: "2023-11-02" }),
    ]);
  });

  it("drops an unlock date and keeps the due date on the same line", async () => {
    const result = await draftFacts(
      input("Posted Nov 2, due Nov 16."),
      fakeGateway.ok({
        facts: [
          { subject: "Nov 2", kind: "deadline", value: "d1", replaces: null, passageId: "0" },
          { subject: "Nov 16", kind: "deadline", value: "d2", replaces: null, passageId: "0" },
        ],
      }),
    );
    expect(result.facts.map((fact) => fact.value)).toEqual(["2026-11-16"]);
    const available = await draftFacts(
      input("Competitive profiles\nAvailable after Oct 5, 2026\nDue: Mon Oct 26, 2026"),
      fakeGateway.ok({
        facts: [
          { subject: "Competitive profiles", kind: "deadline", value: "2026-10-05", replaces: null, passageId: "0" },
          { subject: "Competitive profiles", kind: "deadline", value: "2026-10-26", replaces: null, passageId: "0" },
        ],
      }),
    );
    expect(available.facts.map((fact) => fact.value)).toEqual(["2026-10-26"]);
    const soon = await draftFacts(
      input("Assignment 2 is due soon, available after Nov 2."),
      fakeGateway.ok({
        facts: [{ subject: "Assignment 2", kind: "deadline", value: "2026-11-02", replaces: null, passageId: "0" }],
      }),
    );
    expect(soon.facts).toEqual([]);
  });

  it("keeps January after a December exam in the next year", async () => {
    const passage = "Final exam is held on December 17, 2026. Homework 1 is due January 20.";
    expect(ruleFacts(input(passage))).toEqual([
      expect.objectContaining({ subject: "homework-1:deadline", value: "2027-01-20", origin: "rule" }),
    ]);    const gateway = fakeGateway.ok({
      facts: [{ subject: "Homework 1", kind: "deadline", value: "d2", replaces: null, passageId: "0" }],
    });
    const result = await draftFacts(input(passage), gateway);
    expect(gateway.calls[0].prompt).toContain("2026-12-17");
    expect(gateway.calls[0].prompt).toContain("2027-01-20");
    expect(result.facts).toEqual([
      expect.objectContaining({ subject: "homework-1:deadline", value: "2027-01-20", origin: "rule" }),
    ]);
  });

  it("accepts HW8 when the page writes HW 8", async () => {
    const result = await draftFacts(
      input("HW 8 is due Nov 2."),
      fakeGateway.ok({
        facts: [{ subject: "HW8", kind: "deadline", value: "d1", replaces: null, passageId: "0" }],
      }),
    );
    expect(result.rejected).toEqual([]);
    expect(result.facts).toEqual([
      expect.objectContaining({ subject: "homework-8:deadline", value: "2026-11-02" }),
    ]);
    const spelledOut = await draftFacts(
      input("Homework 8 is due Nov 2."),
      fakeGateway.ok({
        facts: [{ subject: "HW8", kind: "deadline", value: "d1", replaces: null, passageId: "0" }],
      }),
    );
    expect(spelledOut.rejected.map((entry) => entry.reason)).toEqual([
      '"HW8" is not in passage 0.',
    ]);
  });

  it("rejects a subject or a date id from another passage", async () => {
    const result = await draftFacts(
      input("Notes mention Nov 2.", "Later notes mention Nov 16."),
      fakeGateway.ok({
        facts: [
          { subject: "Not in the passage", kind: "deadline", value: "d1", replaces: null, passageId: "0" },
          { subject: "Nov 16", kind: "deadline", value: "d2", replaces: null, passageId: "1" },
        ],
      }),
    );
    expect(result.facts).toEqual([]);
    expect(result.rejected.map((entry) => entry.reason)).toEqual([
      '"Not in the passage" is not in passage 0.',
      "The date d2 is not one of the dates read in passage 1.",
    ]);
  });

  it("keeps two different items that are due the same day", async () => {
    const result = await draftFacts(
      input("Assignment 2 is due Oct 1.\nQuiz 9 is due Oct 1."),
      fakeGateway.ok({
        facts: [
          { subject: "Quiz 9", kind: "deadline", value: "2026-10-01", replaces: null, passageId: "0" },
        ],
      }),
    );
    expect(result.facts.map((fact) => fact.subject).sort()).toEqual([
      "assignment-2:deadline",
      "quiz-9:exam-date",
    ]);
  });
});

describe("the label recorded for a model fact", () => {
  it("records the wording the model used, which is proven present in the passage", async () => {
    const result = await draftFacts(
      input("HW 9 refactoring session 19 NOV."),
      fakeGateway.ok({
        facts: [
          { subject: "HW 9", kind: "deadline", value: "2026-11-19", replaces: null, passageId: "0" },
        ],
      }),
    );
    expect(result.rejected).toEqual([]);
    expect(
      result.facts.filter((fact) => fact.origin === "model").map((fact) => `${fact.subject}=${fact.label}`),
    ).toEqual(["homework-9:deadline=HW 9"]);
  });
});

describe("matching a model's item name against the page", () => {
  const withSubject = (page: string, facts: unknown[]) =>
    draftFacts(input(page), fakeGateway.ok({ facts }));

  it("accepts a plural heading naming the singular item", async () => {
    // A page heads a section "Midterms" and the model writes "Midterm". The
    // exam place is model-only, so without this the room is lost entirely.
    const result = await withSubject("Midterms\nStatler Hall 185", [
      { subject: "Midterm", kind: "exam-place", value: "Statler Hall 185", replaces: null, passageId: "0" },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.facts.map((fact) => `${fact.subject}=${fact.value}`)).toEqual([
      "midterm:exam-place=Statler Hall 185",
    ]);
  });

  it("accepts a page that separates or abbreviates the words", async () => {
    // Main accepted these, because it compared letters and digits as one
    // string. A run-based comparison rejected them, so the spelling tolerance
    // is kept: the page may put any separator run inside the name.
    const cases: Array<[string, string]> = [
      ["Mid-Term exam\nStatler Hall 185", "Midterm"],
      ["Midterms\nStatler Hall 185", "Midterm"],
      ["H.W. 8\nStatler Hall 185", "HW 8"],
      ["Pre-lim 2\nStatler Hall 185", "Prelim 2"],
      ["Assignment # 3\nStatler Hall 185", "Assignment 3"],
      ["H.W. #8\nStatler Hall 185", "HW 8"],
      ["Homework   12\nStatler Hall 185", "Homework 12"],
      ["Problem  Set   3\nStatler Hall 185", "Problem Set 3"],
      ["Quiz  -  3\nStatler Hall 185", "Quiz 3"],
    ];
    for (const [page, subject] of cases) {
      const result = await withSubject(page, [
        { subject, kind: "exam-place", value: "Statler Hall 185", replaces: null, passageId: "0" },
      ]);
      expect(result.rejected).toEqual([]);
      expect(result.facts.some((fact) => fact.origin === "model")).toBe(true);
    }
  });

  it("does not prove an item from the middle of a longer word", async () => {
    // "Prelab 4" and "Collab 4" are not "Lab 4". Main accepted them; a match
    // must now start at a word start.
    for (const page of ["Prelab 4 meets\nStatler Hall 185", "Postlab 4\nStatler Hall 185", "Collab 4\nStatler Hall 185"]) {
      const result = await withSubject(page, [
        { subject: "Lab 4", kind: "exam-place", value: "Statler Hall 185", replaces: null, passageId: "0" },
      ]);
      expect(result.facts.filter((fact) => fact.origin === "model")).toEqual([]);
    }
  });

  it("does not prove one item number with a longer one", async () => {
    // "Homework 1" must not be proven by a page about Homework 10. The rule
    // path already finds the real item, so the model fact is the risk.
    const wrong = await withSubject("Homework 10 is due November 6, 2026.", [
      { subject: "Homework 1", kind: "deadline", value: "2026-11-06", replaces: null, passageId: "0" },
    ]);
    expect(wrong.rejected.map((entry) => entry.reason)).toEqual([
      '"Homework 1" is not in passage 0.',
    ]);
    // The real item still matches, and the rule path already found it.
    const right = await withSubject("Homework 10 is due November 6, 2026.", [
      { subject: "Homework 10", kind: "deadline", value: "2026-11-06", replaces: null, passageId: "0" },
    ]);
    expect(right.rejected).toEqual([]);
    expect(right.facts.map((fact) => fact.subject)).toEqual(["homework-10:deadline"]);
  });

  it("still matches an unspaced page wording", async () => {
    const result = await withSubject("HW 9 refactoring session 19 NOV.", [
      { subject: "HW9", kind: "deadline", value: "2026-11-19", replaces: null, passageId: "0" },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.facts.map((fact) => fact.subject)).toEqual(["homework-9:deadline"]);
  });
});

describe("due lines with a title above them", () => {
  it("names a due line from the title above it", () => {
    expect(ruleFacts(input(
      "Final Communication Deliverable and Client Handoff (team)\nDue Dec 7 at 11:59pm\n",
    ))).toEqual([
      expect.objectContaining({
        subject: "final-communication-deliverable-and-client-handoff-team:deadline",
        value: "2026-12-07",
      }),
    ]);
    expect(ruleFacts(input(
      "Final Communication Deliverable and Client Handoff (team)\nnot yet graded\nDue Dec 7 at 11:59pm\n",
    ))).toEqual([
      expect.objectContaining({ value: "2026-12-07" }),
    ]);
    expect(ruleFacts(input("Assignment 2\nDue Oct 1\nDue Oct 8\n"))).toEqual([
      expect.objectContaining({ subject: "assignment-2:deadline", value: "2026-10-01" }),
    ]);
    expect(ruleFacts(input("Late Due Date: Nov 28\n"))).toEqual([]);
    expect(ruleFacts(input(
      "Assignment 2\nDue Dec 7 at 11:59pm\nAssignment 3\nDue Dec 7 at 11:59pm\n",
    )).map((fact) => fact.subject)).toEqual(["assignment-2:deadline", "assignment-3:deadline"]);
    expect(ruleFacts(input("Lab 4 (no submission)\nDue Dec 7 at 11:59pm\n"))).toEqual([
      expect.objectContaining({ subject: "lab-4:deadline", value: "2026-12-07" }),
    ]);
  });

  it("borrows the last line of the previous passage unless that passage ended on Due", () => {
    expect(ruleFacts(input(
      "Client handoff\n",
      "Due Dec 7 at 11:59pm\n",
    ))).toEqual([
      expect.objectContaining({ subject: "client-handoff:deadline", value: "2026-12-07", passage: 1 }),
    ]);
    expect(ruleFacts(input(
      "Client handoff\nDue Dec 1\n",
      "Due Dec 7 at 11:59pm\n",
    ))).toEqual([
      expect.objectContaining({ value: "2026-12-01" }),
    ]);
  });
});
