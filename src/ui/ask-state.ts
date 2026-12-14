// Ask state for the library page (plan Step 9, screen rule 6). Pure: no
// React, no fetch, no storage. Each course keeps its own draft, pending
// question, answer and error while the student moves between screens, and a
// page reload starts empty because nothing here is saved.
//
// The answer type is a parameter: Step 10 uses the Ask route's `AskResult`.
//
// Two rules keep courses apart:
// - an answer or error is applied only when its course's latest question has
//   that request id and is still waiting; anything else is late and changes
//   nothing, and
// - an event names its course and changes only that course's entry.

export type CourseAsk<R> = {
  // What is typed in the question box.
  draft: string;
  // The question being answered now, if any.
  pending: { requestId: string; question: string } | null;
  // The question the answer or error below belongs to.
  asked: string | null;
  answer: R | null;
  error: string | null;
};

export type AskState<R> = {
  // The course the Ask screen shows. Null until one is chosen.
  current: string | null;
  courses: Readonly<Record<string, CourseAsk<R>>>;
};

export type AskEvent<R> =
  | { type: "switch"; courseId: string }
  | { type: "type"; courseId: string; text: string }
  // Asks the course's draft. `requestId` is new for every question.
  | { type: "ask"; courseId: string; requestId: string }
  | { type: "answer"; courseId: string; requestId: string; answer: R }
  | { type: "error"; courseId: string; requestId: string; message: string };

export function emptyAsk<R>(): AskState<R> {
  return { current: null, courses: {} };
}

const EMPTY: CourseAsk<never> = { draft: "", pending: null, asked: null, answer: null, error: null };

// A course's entry; a course never asked in is empty.
export function courseAsk<R>(state: AskState<R>, courseId: string): CourseAsk<R> {
  return state.courses[courseId] ?? EMPTY;
}

// The next state. An event that changes nothing returns `state` itself.
export function askReducer<R>(state: AskState<R>, event: AskEvent<R>): AskState<R> {
  const entry = courseAsk(state, event.courseId);
  switch (event.type) {
    case "switch":
      return state.current === event.courseId ? state : { ...state, current: event.courseId };
    case "type":
      return entry.draft === event.text ? state : put(state, event.courseId, { ...entry, draft: event.text });
    case "ask": {
      const question = entry.draft.trim();
      if (question === "") return state;
      // A newer question replaces a waiting one; the older answer will be late.
      return put(state, event.courseId, {
        ...entry,
        draft: "",
        pending: { requestId: event.requestId, question },
      });
    }
    case "answer":
      if (entry.pending?.requestId !== event.requestId) return state;
      return put(state, event.courseId, {
        ...entry,
        pending: null,
        asked: entry.pending.question,
        answer: event.answer,
        error: null,
      });
    case "error":
      if (entry.pending?.requestId !== event.requestId) return state;
      return put(state, event.courseId, {
        // The question goes back in the box, unless the student typed again.
        draft: entry.draft === "" ? entry.pending.question : entry.draft,
        pending: null,
        asked: entry.pending.question,
        answer: null,
        error: event.message,
      });
  }
}

function put<R>(state: AskState<R>, courseId: string, entry: CourseAsk<R>): AskState<R> {
  return { ...state, courses: { ...state.courses, [courseId]: entry } };
}
