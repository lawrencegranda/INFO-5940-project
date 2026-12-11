// The course Ask screen (plan Step 10, US-26; screen rules 5, 6, 7, 20, 21).
//
// One question and one result, not a chat: the route answers once and keeps
// no conversation, so the page shows what was asked and what came back, and
// nothing earlier. The state lives in `ask-state.ts` and is held by the frame
// (`useAsk` in App.tsx), so each course's draft, waiting question and last
// result stay while the student moves between screens, and a reload clears
// them (rule 6).
//
// What the page can say truthfully, and nothing more:
// - an answer's citations are one list for the whole answer, so sources are
//   listed under it, grouped by file, with no inline [1] markers;
// - the route checks that every cited passage was retrieved from this course,
//   not that the text says what the passage says, so the page never says
//   "verified";
// - the route sends one response with no progress, so waiting shows the
//   question, that it can take a minute, and how long it has been. No spinner
//   and no made-up steps;
// - the route reports no conflicts, so when the course's files give different
//   dates the page links to the check page that already shows them.
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import type {
  ApiResult,
  AskResult,
  Course,
  EvidenceRef,
  FetchedPassage,
  LibraryApi,
  StoredDocument,
} from "../api.ts";
import { askReducer, courseAsk, emptyAsk, type AskState, type CourseAsk } from "../ask-state.ts";
import { courseColours } from "../course-colours.ts";
import {
  courseItems,
  courseShortName,
  differs,
  documentName,
  elapsedLabel,
  itemName,
  nextDate,
  passagesByFile,
  passageWhere,
  plural,
  quoteStart,
  savedDates,
  shortDay,
  todayDay,
} from "../view.ts";
import {
  courseHref,
  documentHref,
  filesHref,
  InfoIcon,
  itemHref,
  Loading,
  LoadProblem,
  Page,
  StatusIcon,
  useHeadingFocus,
  type Load,
} from "./Document.tsx";

export type AskApi = Pick<
  LibraryApi,
  "ask" | "listCourses" | "listCourseDocuments" | "readPassages" | "readConflicts"
>;

export const askHref = (courseId?: string | null) =>
  courseId ? `#/ask/${encodeURIComponent(courseId)}` : "#/ask";

// `#/ask/<courseId>` names the course; `#/ask` names none.
export function askCourseFromHash(hash: string): string | null {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/");
  if (parts[0] !== "ask" || !parts[1]) return null;
  try {
    return decodeURIComponent(parts[1]);
  } catch {
    return parts[1];
  }
}

// ---- State held by the frame ----------------------------------------------------

export type AskController = {
  state: AskState<AskResult>;
  switchTo(courseId: string): void;
  type(courseId: string, text: string): void;
  // Asks the course's draft. A blank draft is not asked.
  send(courseId: string): void;
  // When a waiting question was sent, for the elapsed time.
  startedAt(requestId: string): number | undefined;
};

export const NOT_IN_LIBRARY = "This course is not in your library any more.";

function newRequestId(): string {
  const random = globalThis.crypto?.randomUUID?.();
  return random ?? `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// Kept by App.tsx above every screen, so a question keeps waiting, and its
// answer lands, while the Ask screen is not on screen.
export function useAsk(api: Pick<LibraryApi, "ask">, clock: () => number = Date.now): AskController {
  const [state, dispatch] = useReducer(askReducer<AskResult>, undefined, () => emptyAsk<AskResult>());
  const latest = useRef(state);
  latest.current = state;
  const started = useRef(new Map<string, number>());

  const send = useCallback(
    (courseId: string) => {
      const question = courseAsk(latest.current, courseId).draft.trim();
      if (question === "") return;
      const requestId = newRequestId();
      started.current.set(requestId, clock());
      dispatch({ type: "ask", courseId, requestId });
      void api.ask(courseId, requestId, question).then((result) => {
        started.current.delete(requestId);
        // The reducer drops anything that is not this course's latest question.
        if (result.kind === "ok" && result.value.status !== "error") {
          dispatch({ type: "answer", courseId, requestId, answer: result.value });
          return;
        }
        dispatch({ type: "error", courseId, requestId, message: askProblem(result) });
      });
    },
    [api, clock],
  );

  return useMemo(
    () => ({
      state,
      switchTo: (courseId: string) => dispatch({ type: "switch", courseId }),
      type: (courseId: string, text: string) => dispatch({ type: "type", courseId, text }),
      send,
      startedAt: (requestId: string) => started.current.get(requestId),
    }),
    [state, send],
  );
}

function askProblem(result: ApiResult<AskResult>): string {
  if (result.kind === "ok") return result.value.status === "error" ? result.value.reason : "";
  if (result.kind === "not-found") return NOT_IN_LIBRARY;
  if (result.kind === "error") return result.message;
  return "The library sent an answer the page could not read.";
}

// ---- The screen -------------------------------------------------------------------

export function Ask(props: {
  api: AskApi;
  ask: AskController;
  hash: string;
  focusHeading: boolean;
  today?: string;
  // How often the elapsed time is redrawn. Tests make it short.
  tickMs?: number;
}) {
  const { api, ask } = props;
  const [courses, setCourses] = useState<Load<Course[]>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void api.listCourses().then((result) => {
      if (!live) return;
      setCourses(
        result.kind === "ok"
          ? { state: "ready", value: result.value }
          : { state: "error", message: result.kind === "error" ? result.message : "The courses could not be read." },
      );
    });
    return () => {
      live = false;
    };
  }, [api, attempt]);

  const list = courses.state === "ready" ? courses.value : [];
  const named = askCourseFromHash(props.hash);
  const courseId = named ?? ask.state.current ?? list[0]?.id ?? null;
  const course = list.find((entry) => entry.id === courseId) ?? null;
  const colours = useMemo(() => courseColours(list.map((entry) => entry.id)), [list]);
  const heading = useHeadingFocus(props.focusHeading, courses.state !== "loading");

  // The screen shows one course's entry; switching never touches the others.
  const { switchTo } = ask;
  useEffect(() => {
    if (course) switchTo(course.id);
  }, [course, switchTo]);

  if (courses.state === "loading") {
    return (
      <Page testId="ask-screen-region">
        <Loading />
      </Page>
    );
  }

  const name = course ? courseShortName(course.title) : null;

  return (
    <Page testId="ask-screen-region">
      <header className="head head-tight">
        <div className="head-title">
          {course ? (
            <span
              className="course-mark"
              style={{ "--c": colours.get(course.id) } as CSSProperties}
              aria-hidden="true"
            />
          ) : null}
          <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="ask-title-text">
            {name ? `Ask ${name}` : "Ask"}
          </h1>
        </div>
      </header>

      {courses.state === "error" ? (
        <LoadProblem
          message={courses.message}
          onRetry={() => setAttempt((count) => count + 1)}
          testId="ask-problem-region"
        />
      ) : list.length === 0 ? (
        <div className="quiet-box" data-testid="ask-empty-region">
          <p className="quiet-title">Ask needs a course with saved files</p>
          <p>Import files and add them to a course. Ask answers only from those files.</p>
          <a href="#/import" data-testid="ask-import-link">
            Import files
          </a>
        </div>
      ) : (
        <>
          <CoursePicker courses={list} courseId={course?.id ?? null} state={ask.state} />
          {course ? (
            <CourseAskView
              key={course.id}
              api={api}
              ask={ask}
              course={course}
              name={name ?? course.title}
              today={props.today ?? todayDay()}
              tickMs={props.tickMs ?? 1000}
            />
          ) : (
            <p className="quiet" role="alert" data-testid="ask-missing-text">
              This course is not in your library. Choose one of your courses above.
            </p>
          )}
        </>
      )}
    </Page>
  );
}

// The course is chosen with one dropdown. Other courses with a question
// waiting or a result are named below it, as text (rule 2, rule 16).
function CoursePicker(props: { courses: readonly Course[]; courseId: string | null; state: AskState<AskResult> }) {
  const others = props.courses.flatMap((course) => {
    if (course.id === props.courseId) return [];
    const entry = courseAsk(props.state, course.id);
    const status = entry.pending ? "waiting" : entry.asked !== null ? "answered" : null;
    return status ? [{ course, status }] : [];
  });
  return (
    <div className="ask-course">
      <label htmlFor="ask-course" className="ask-label">
        Course
      </label>
      <div className="select-wrap">
        <select
          id="ask-course"
          className="select"
          value={props.courseId ?? ""}
          onChange={(event) => {
            window.location.hash = askHref(event.target.value);
          }}
          data-testid="ask-course-select"
        >
          {props.courseId === null ? <option value="">Choose a course</option> : null}
          {props.courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </select>
      </div>
      {others.length > 0 ? (
        <p className="ask-others" data-testid="ask-others-text">
          <span>Also asked:</span>
          {others.map(({ course, status }) => (
            <a key={course.id} href={askHref(course.id)} data-testid="ask-other-link">
              {courseShortName(course.title)}, {status === "waiting" ? "Waiting" : "Answered"}
            </a>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function CourseAskView(props: {
  api: AskApi;
  ask: AskController;
  course: Course;
  name: string;
  today: string;
  tickMs: number;
}) {
  const { ask, course, name } = props;
  const entry = courseAsk(ask.state, course.id);
  const input = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    ask.send(course.id);
  }

  return (
    <>
      <form className="ask-form" onSubmit={submit} data-testid="ask-question-form">
        <label htmlFor="ask-question" className="ask-label">
          Your question
        </label>
        <div className="ask-box">
          <input
            ref={input}
            id="ask-question"
            className="input"
            type="text"
            autoComplete="off"
            value={entry.draft}
            placeholder={`Ask about ${name}'s saved files`}
            onChange={(event) => ask.type(course.id, event.target.value)}
            data-testid="ask-question-input"
          />
          <button
            type="submit"
            className="button button-primary"
            disabled={entry.draft.trim() === ""}
            data-testid="ask-submit-button"
          >
            Ask
          </button>
        </div>
        {entry.pending ? (
          <p className="ask-hint" data-testid="ask-replace-text">
            Asking again replaces the question below.
          </p>
        ) : null}
      </form>

      {entry.pending ? (
        <Waiting ask={ask} entry={entry} name={name} tickMs={props.tickMs} />
      ) : entry.asked !== null ? (
        <Result api={props.api} course={course} name={name} entry={entry} today={props.today} />
      ) : null}

      <p className="ask-note" data-testid="ask-note-text">
        Answers come only from files saved in {name}. Ask isn't saved; reloading the page clears it.
      </p>
    </>
  );
}

// ---- Waiting ---------------------------------------------------------------------

function Waiting(props: { ask: AskController; entry: CourseAsk<AskResult>; name: string; tickMs: number }) {
  const pending = props.entry.pending;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), props.tickMs);
    return () => clearInterval(timer);
  }, [props.tickMs]);
  if (!pending) return null;
  const since = props.ask.startedAt(pending.requestId) ?? now;
  return (
    <section className="ask-result" aria-labelledby="ask-asked" data-testid="ask-waiting-region">
      <Asked question={pending.question} />
      <div className="ask-status">
        <StatusIcon tone="waiting" />
        <div className="ask-status-text">
          {/* Announced once; the elapsed time below is not, so a screen reader
              is not interrupted every second. */}
          <p role="status">
            Looking through {props.name}'s files and writing an answer. On this laptop this can take a minute.
          </p>
          <p className="ask-elapsed" data-testid="ask-elapsed-text">
            Waiting {elapsedLabel(now - since)}
          </p>
        </div>
      </div>
      <p className="ask-body">You can switch pages or courses. The answer will be here when you come back.</p>
    </section>
  );
}

function Asked(props: { question: string }) {
  return (
    <div className="ask-asked">
      <p className="ask-label" id="ask-asked">
        You asked
      </p>
      <p className="ask-question" data-testid="ask-question-text">
        {props.question}
      </p>
    </div>
  );
}

// ---- Results -----------------------------------------------------------------------

function Result(props: {
  api: AskApi;
  course: Course;
  name: string;
  entry: CourseAsk<AskResult>;
  today: string;
}) {
  const { api, course, name, entry } = props;
  const result = entry.answer;
  const asked = entry.asked ?? "";

  return (
    <section className="ask-result" aria-labelledby="ask-asked" data-testid="ask-result-region">
      <Asked question={asked} />
      {result && (result.status === "answer" || result.status === "retrieval-only") ? (
        <DatesDiffer api={api} course={course} name={name} today={props.today} />
      ) : null}
      {entry.error !== null ? (
        <>
          <ResultHead tone="problem" title="Ask couldn't finish" />
          <p className="ask-body" data-testid="ask-reason-text">
            {entry.error}
          </p>
          <p className="ask-body">Your question is back in the box above. Press Ask to try again.</p>
        </>
      ) : result?.status === "answer" ? (
        <>
          <h2 className="ask-title" data-testid="ask-status-text">
            Answer
          </h2>
          <p className="ask-answer" data-testid="ask-answer-text">
            {result.text}
          </p>
          <p className="ask-model" data-testid="ask-model-text">
            Written by {result.model} on this laptop.
          </p>
          <CitedSources key={result.questionId} api={api} course={course} name={name} refs={result.citations} />
        </>
      ) : result?.status === "retrieval-only" ? (
        <>
          <ResultHead tone="info" title="No written answer: the local model isn't available" />
          <p className="ask-body">
            Here are the passages in {name}'s files that match your question. Read them to find the answer.
          </p>
          <FileGroups
            key={result.questionId}
            api={api}
            course={course}
            title={`Passages that match (${result.passages.length})`}
            passages={result.passages}
            missing={0}
          />
        </>
      ) : result?.status === "no-evidence" ? (
        <>
          <ResultHead tone="info" title={`Nothing in ${name}'s saved files matches this question`} />
          <p className="ask-body">
            Ask doesn't guess. Try words that appear in the files, or look through the course's files.
          </p>
          <div className="actions">
            <a href={filesHref(course.id)} data-testid="ask-files-link">
              Show all files
            </a>
            <a href="#/import" data-testid="ask-import-link">
              Import files
            </a>
          </div>
        </>
      ) : result?.status === "search-unavailable" ? (
        <>
          <ResultHead tone="problem" title="Search can't be read right now" />
          <p className="ask-body">
            Ask finds passages with the course's word search, and it can't be read right now. You can still open
            the course's files.
          </p>
          <div className="actions">
            <a href={filesHref(course.id)} data-testid="ask-files-link">
              Show all files
            </a>
          </div>
        </>
      ) : null}
    </section>
  );
}

function ResultHead(props: { tone: "info" | "problem"; title: string }) {
  return (
    <h2 className="ask-title with-icon" data-testid="ask-status-text">
      {props.tone === "info" ? <InfoIcon /> : <StatusIcon tone="problem" />}
      <span>{props.title}</span>
    </h2>
  );
}

// Screen rule 18 from Ask: when the course's files give different dates for
// an item still ahead, one line above the result links to where they are
// compared. It does not say the answer is affected; the route cannot tell.
function DatesDiffer(props: { api: AskApi; course: Course; name: string; today: string }) {
  const { api, course, today } = props;
  const [items, setItems] = useState<Array<{ key: string; dates: string[] }>>([]);
  useEffect(() => {
    let live = true;
    void api.readConflicts(course.id).then((result) => {
      if (!live || result.kind !== "ok") return;
      setItems(
        courseItems(result.value.results)
          .filter((item) => differs(item) && nextDate(item, today) !== null)
          .map((item) => ({ key: item.key, dates: item.dates.map((group) => group.value) })),
      );
    });
    return () => {
      live = false;
    };
  }, [api, course.id, today]);
  if (items.length === 0) return null;
  const shown = items.slice(0, 3);
  const rest = items.length - shown.length;
  return (
    <a
      className="callout ask-differ"
      href={items.length === 1 ? itemHref(course.id, items[0].key) : courseHref(course.id)}
      data-testid="ask-differ-link"
    >
      <StatusIcon tone="problem" />
      <span className="callout-text">
        <strong>Some dates in {props.name}'s files differ</strong>
        <span>
          {shown
            .map((item) => `${itemName(item.key)}: ${item.dates.map((date) => shortDay(date, today)).join(" or ")}`)
            .join("; ")}
          {rest > 0 ? `; and ${plural(rest, "more item", "more items")}` : ""}
        </span>
      </span>
      <span className="go">Check them</span>
    </a>
  );
}

// An answer's citations are ids; the quoted words come from `/passages`.
function CitedSources(props: { api: AskApi; course: Course; name: string; refs: EvidenceRef[] }) {
  const { api, course, refs } = props;
  const [load, setLoad] = useState<Load<{ items: FetchedPassage[]; missing: number }>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void api.readPassages(course.id, refs).then((result) => {
      if (!live) return;
      setLoad(
        result.kind === "ok"
          ? { state: "ready", value: { items: result.value.items, missing: result.value.missing.length } }
          : {
              state: "error",
              message: `The quoted words could not be read. ${result.kind === "error" ? result.message : ""}`.trim(),
            },
      );
    });
    return () => {
      live = false;
    };
  }, [api, course.id, refs, attempt]);
  const title = `Sources this answer cites (${refs.length})`;
  if (load.state === "loading") {
    return (
      <section className="sources" aria-label={title} data-testid="ask-sources-region">
        <h3 className="sources-title">{title}</h3>
        <Loading />
      </section>
    );
  }
  if (load.state !== "ready") {
    return (
      <section className="sources" aria-label={title} data-testid="ask-sources-region">
        <h3 className="sources-title">{title}</h3>
        <LoadProblem
          message={load.state === "error" ? load.message : "The quoted words could not be read."}
          onRetry={() => setAttempt((count) => count + 1)}
          testId="ask-sources-problem-region"
        />
      </section>
    );
  }
  return (
    <FileGroups api={api} course={course} title={title} passages={load.value.items} missing={load.value.missing} />
  );
}

// Passages grouped by file. File names and saved dates come from the course's
// file list. Nothing is merged: two files that give two dates stay two groups.
function FileGroups(props: {
  api: AskApi;
  course: Course;
  title: string;
  passages: readonly FetchedPassage[];
  missing: number;
}) {
  const { api, course } = props;
  const [files, setFiles] = useState<ReadonlyMap<string, StoredDocument> | null>(null);
  useEffect(() => {
    let live = true;
    void api.listCourseDocuments(course.id).then((result) => {
      if (!live) return;
      setFiles(new Map(result.kind === "ok" ? result.value.map((doc) => [doc.id, doc]) : []));
    });
    return () => {
      live = false;
    };
  }, [api, course.id]);
  const groups = passagesByFile(props.passages);
  return (
    <section className="sources" aria-label={props.title} data-testid="ask-sources-region">
      <h3 className="sources-title">{props.title}</h3>
      {props.missing > 0 ? (
        <p className="ask-hint" data-testid="ask-missing-sources-text">
          {plural(props.missing, "cited passage is", "cited passages are")} no longer in {course.title}'s files.
        </p>
      ) : null}
      {files === null ? (
        <Loading />
      ) : (
        <ul className="source-list">
          {groups.map((group) => {
            const doc = files.get(group.documentId);
            const saved = doc ? savedDates(doc)[0] : null;
            return (
              <li key={group.documentId} className="source" data-testid="ask-file-region">
                <p className="source-name">{doc ? documentName(doc) : "A file in this course"}</p>
                {saved ? (
                  <p className="source-meta">{`${saved.label} ${saved.value}`}</p>
                ) : null}
                <ol className="passages">
                  {group.passages.map((passage) => (
                    <Passage key={passage.ref.passageId} passage={passage} />
                  ))}
                </ol>
                <div className="actions">
                  <a href={documentHref(course.id, group.documentId)} data-testid="ask-open-link">
                    Open your saved copy
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Passage(props: { passage: FetchedPassage }) {
  const { passage } = props;
  const [open, setOpen] = useState(false);
  const start = quoteStart(passage.quote);
  return (
    <li className="passage">
      <p className="passage-where">
        {passageWhere(passage.location)}
        {passage.complete ? "" : " · part of a longer passage"}
      </p>
      <blockquote data-testid="ask-quote-text">{open || !start.cut ? passage.quote.trim() : start.text}</blockquote>
      {start.cut ? (
        <button
          type="button"
          className="link-button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          data-testid="ask-more-button"
        >
          {open ? "Show less" : "Show more"}
        </button>
      ) : null}
    </li>
  );
}
