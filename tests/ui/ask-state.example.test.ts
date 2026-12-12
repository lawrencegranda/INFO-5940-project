// Step 9: Ask state examples (screen rule 6).
import { describe, expect, it } from "vitest";
import { askReducer, courseAsk, emptyAsk, type AskEvent, type AskState } from "../../src/ui/ask-state.ts";

type Answer = { text: string };

function run(events: AskEvent<Answer>[], start: AskState<Answer> = emptyAsk<Answer>()): AskState<Answer> {
  return events.reduce(askReducer<Answer>, start);
}

describe("Ask state (rule 6)", () => {
  it("starts empty: nothing is saved, so a reload starts here", () => {
    const state = emptyAsk<Answer>();
    expect(state.current).toBeNull();
    expect(courseAsk(state, "info")).toEqual({ draft: "", pending: null, asked: null, answer: null, error: null });
  });

  it("asks the draft, waits, and shows the answer with its question", () => {
    const asking = run([
      { type: "switch", courseId: "info" },
      { type: "type", courseId: "info", text: "  When is the final exam?  " },
      { type: "ask", courseId: "info", requestId: "r1" },
    ]);
    expect(courseAsk(asking, "info")).toMatchObject({
      draft: "",
      pending: { requestId: "r1", question: "When is the final exam?" },
    });
    const answered = askReducer(asking, {
      type: "answer",
      courseId: "info",
      requestId: "r1",
      answer: { text: "December 17." },
    });
    expect(courseAsk(answered, "info")).toEqual({
      draft: "",
      pending: null,
      asked: "When is the final exam?",
      answer: { text: "December 17." },
      error: null,
    });
  });

  it("does not ask an empty or blank draft", () => {
    const state = run([{ type: "type", courseId: "info", text: "   " }]);
    expect(askReducer(state, { type: "ask", courseId: "info", requestId: "r1" })).toBe(state);
  });

  it("ignores a late answer to an older question in the same course", () => {
    const state = run([
      { type: "type", courseId: "info", text: "First question" },
      { type: "ask", courseId: "info", requestId: "r1" },
      { type: "type", courseId: "info", text: "Second question" },
      { type: "ask", courseId: "info", requestId: "r2" },
    ]);
    const late = askReducer(state, { type: "answer", courseId: "info", requestId: "r1", answer: { text: "old" } });
    expect(late).toBe(state);
    const answered = askReducer(late, { type: "answer", courseId: "info", requestId: "r2", answer: { text: "new" } });
    expect(courseAsk(answered, "info")).toMatchObject({ asked: "Second question", answer: { text: "new" } });
    // An answer that already landed is not replaced by a repeat.
    expect(askReducer(answered, { type: "answer", courseId: "info", requestId: "r2", answer: { text: "again" } })).toBe(
      answered,
    );
  });

  it("never lets a course A answer land in course B", () => {
    const state = run([
      { type: "type", courseId: "info", text: "Exam place?" },
      { type: "ask", courseId: "info", requestId: "r1" },
      { type: "switch", courseId: "hist" },
      { type: "type", courseId: "hist", text: "Essay length?" },
      { type: "ask", courseId: "hist", requestId: "r2" },
    ]);
    // An answer to INFO's request, sent as if for HIST, changes nothing.
    expect(askReducer(state, { type: "answer", courseId: "hist", requestId: "r1", answer: { text: "x" } })).toBe(state);
    const info = askReducer(state, { type: "answer", courseId: "info", requestId: "r1", answer: { text: "Barton Hall" } });
    expect(courseAsk(info, "hist")).toBe(courseAsk(state, "hist"));
    expect(courseAsk(info, "info").answer).toEqual({ text: "Barton Hall" });
    expect(info.current).toBe("hist");
  });

  it("keeps each course's draft when switching between courses", () => {
    const state = run([
      { type: "switch", courseId: "info" },
      { type: "type", courseId: "info", text: "half a question" },
      { type: "switch", courseId: "hist" },
      { type: "type", courseId: "hist", text: "another" },
      { type: "switch", courseId: "info" },
    ]);
    expect(courseAsk(state, "info").draft).toBe("half a question");
    expect(courseAsk(state, "hist").draft).toBe("another");
  });

  it("shows an error and puts the question back in the box", () => {
    const state = run([
      { type: "type", courseId: "info", text: "When is PS 9 due?" },
      { type: "ask", courseId: "info", requestId: "r1" },
      { type: "error", courseId: "info", requestId: "r1", message: "The library is not answering." },
    ]);
    expect(courseAsk(state, "info")).toEqual({
      draft: "When is PS 9 due?",
      pending: null,
      asked: "When is PS 9 due?",
      answer: null,
      error: "The library is not answering.",
    });
    // Typing while waiting is kept over the failed question.
    const typed = run([
      { type: "type", courseId: "info", text: "Q1" },
      { type: "ask", courseId: "info", requestId: "r1" },
      { type: "type", courseId: "info", text: "Q2 draft" },
      { type: "error", courseId: "info", requestId: "r1", message: "No." },
    ]);
    expect(courseAsk(typed, "info").draft).toBe("Q2 draft");
  });
});
