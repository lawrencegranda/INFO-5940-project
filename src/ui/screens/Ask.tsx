// The course Ask screen (plan Step 10, US-26; screen rules 5, 6, 7, 20, 21, 23).
//
// One question and one result, not a chat: the route answers once and keeps
// no conversation, so the page shows what was asked and what came back, and
// nothing earlier. The state lives in `ask-state.ts` and is held by the frame
// (`useAsk` in App.tsx), so each course's draft, waiting question and last
// result stay while the student moves between screens, and a reload clears
// them (rule 6).
//
// The page posts to POST /ask. The course control is all courses, one course,
// or a few, and that set is the only set the harness may read. A sentence no
// file said is shown under "Not from a file."
//
// What the page can say truthfully, and nothing more:
// - an answer's citations are one list for the whole answer, so sources are
//   listed under it, grouped by file, with no inline [1] markers;
// - the route checks that every cited passage was retrieved from this course,
//   not that the text says what the passage says, so the page never says
//   "verified";
// - the route sends one response with no progress, so waiting shows the
//   question, that it can take a minute, how long it has been, and three dots
//   that only say it is still working. No made-up steps;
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
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  ApiResult,
  Course,
  HarnessResult,
  EvidenceRef,
  FetchedPassage,
  LibraryApi,
  StoredDocument,
} from "../api.ts";
import { askReducer, courseAsk, emptyAsk, type AskState, type CourseAsk } from "../ask-state.ts";
import { courseColours } from "../course-colours.ts";
import {
  ArrowRightIcon,
  AskIcon,
  ChevronDownIcon,
  ClockIcon,
  CoursesIcon,
  FileIcon,
  GlobeIcon,
  ImportIcon,
  LaptopIcon,
  LockIcon,
  SearchIcon,
  SendIcon,
} from "../icons.tsx";
import {
  askExamples,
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
  type CourseItem,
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
  "listCourses" | "listCourseDocuments" | "readPassages" | "readConflicts"
>;

export const askHref = (courseId?: string | null) =>
  courseId ? `#/ask/${encodeURIComponent(courseId)}` : "#/ask";

// `#/ask/<courseId>` names one course. `#/ask/every` names every course.
// `#/ask/<courseId>/with/<other>` adds courses. `#/ask` names none yet.
// The extra courses stay in the path. A `?` in the hash is not reliable.
export function askCourseFromHash(hash: string): string | null {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/");
  if (parts[0] !== "ask" || !parts[1]) return null;
  try {
    return decodeURIComponent(parts[1]);
  } catch {
    return parts[1];
  }
}

export type AskScope =
  | { kind: "all"; key: "*"; courses: null; primaryId: null; also: readonly string[] }
  | { kind: "some"; key: string; courses: string[]; primaryId: string; also: readonly string[] }
  | { kind: "missing"; id: string };

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function askScopeFromHash(hash: string, known: readonly string[]): AskScope | null {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/");
  if (parts[0] !== "ask" || !parts[1]) return null;
  if (parts[1] === "every") {
    return { kind: "all", key: "*", courses: null, primaryId: null, also: [] };
  }
  const id = decodePart(parts[1]);
  if (!known.includes(id)) return { kind: "missing", id };
  const also =
    parts[2] === "with"
      ? parts
          .slice(3)
          .map(decodePart)
          .filter((courseId, index, all) => known.includes(courseId) && courseId !== id && all.indexOf(courseId) === index)
      : [];
  const courses = [id, ...also];
  const key = courses.length === 1 ? id : [...courses].sort().join(",");
  return { kind: "some", key, courses, primaryId: id, also };
}

export function askScopeHref(primaryId: string | null, also: readonly string[] = []): string {
  if (primaryId === null) return "#/ask/every";
  const extra = also.filter((id) => id !== primaryId);
  const base = askHref(primaryId);
  if (extra.length === 0) return base;
  return `${base}/with/${extra.map((id) => encodeURIComponent(id)).join("/")}`;
}

// ---- State held by the frame ----------------------------------------------------

export type AskController = {
  state: AskState<HarnessResult>;
  switchTo(courseId: string): void;
  type(courseId: string, text: string): void;
  // Asks the draft for this selection. `courses` null reads every course.
  // A blank draft is not asked.
  send(key: string, courses: string[] | null): void;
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
export function useAsk(api: Pick<LibraryApi, "askHarness">, clock: () => number = Date.now): AskController {
  const [state, dispatch] = useReducer(askReducer<HarnessResult>, undefined, () => emptyAsk<HarnessResult>());
  const latest = useRef(state);
  latest.current = state;
  const started = useRef(new Map<string, number>());

  const send = useCallback(
    (key: string, courses: string[] | null) => {
      const question = courseAsk(latest.current, key).draft.trim();
      if (question === "") return;
      const requestId = newRequestId();
      started.current.set(requestId, clock());
      dispatch({ type: "ask", courseId: key, requestId });
      void api.askHarness(requestId, question, courses).then((result) => {
        started.current.delete(requestId);
        // The reducer drops anything that is not this selection's latest question.
        if (result.kind === "ok" && result.value.status !== "error") {
          dispatch({ type: "answer", courseId: key, requestId, answer: result.value });
          return;
        }
        dispatch({ type: "error", courseId: key, requestId, message: askProblem(result) });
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

function askProblem(result: ApiResult<HarnessResult>): string {
  if (result.kind === "ok") return result.value.status === "error" ? result.value.reason : "";
  if (result.kind === "not-found") return NOT_IN_LIBRARY;
  if (result.kind === "error") return result.message;
  return "The library sent an answer the page could not read.";
}

// ---- The screen -------------------------------------------------------------------

// How fast an example question is typed into the empty box, per character.
// The hold and the pause scale with it. 0 shows the first example whole and
// still (tests).
export const TYPING_MS = 45;
const HOLD_STEPS = 58; // about 2.6 s at 45 ms
const PAUSE_STEPS = 16; // about 0.7 s

export function Ask(props: {
  api: AskApi;
  ask: AskController;
  hash: string;
  focusHeading: boolean;
  today?: string;
  // How often the elapsed time is redrawn. Tests make it short.
  tickMs?: number;
  typingMs?: number;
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

  const list = useMemo(() => (courses.state === "ready" ? courses.value : []), [courses]);
  const known = useMemo(() => list.map((entry) => entry.id), [list]);
  const parsed = askScopeFromHash(props.hash, known);
  const fallbackId =
    ask.state.current && known.includes(ask.state.current) ? ask.state.current : (known[0] ?? null);
  const scope: AskScope | null =
    parsed ??
    (fallbackId
      ? { kind: "some", key: fallbackId, courses: [fallbackId], primaryId: fallbackId, also: [] }
      : null);
  const colours = useMemo(() => courseColours(known), [known]);
  const heading = useHeadingFocus(props.focusHeading, courses.state !== "loading");

  // The screen shows one selection's entry; switching never touches the others.
  const { switchTo } = ask;
  const scopeKey = scope && scope.kind !== "missing" ? scope.key : null;
  useEffect(() => {
    if (scopeKey) switchTo(scopeKey);
  }, [scopeKey, switchTo]);

  if (courses.state === "loading") {
    return (
      <Page testId="ask-screen-region">
        <Loading />
      </Page>
    );
  }

  return (
    <Page testId="ask-screen-region">
      <header className="ask-head">
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="ask-title-text">
          Ask
        </h1>
        <p className="ask-sub">Ask one question. It reads only the courses you select.</p>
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
      ) : scope && scope.kind !== "missing" ? (
        <CourseAskView
          api={api}
          ask={ask}
          scope={scope}
          courses={list}
          colours={colours}
          today={props.today ?? todayDay()}
          tickMs={props.tickMs ?? 1000}
          typingMs={props.typingMs ?? TYPING_MS}
        />
      ) : (
        <div className="ask-missing">
          <p role="alert" data-testid="ask-missing-text">
            This course is not in your library. Choose one of your courses.
          </p>
          <CourseSelect courses={list} courseId={null} colours={colours} />
        </div>
      )}
    </Page>
  );
}

// The course is chosen in the question box, with its colour mark (rule 16).
function CourseSelect(props: {
  courses: readonly Course[];
  courseId: string | null;
  colours: ReadonlyMap<string, string>;
}) {
  return (
    <span className="ask-course">
      <span
        className="dot"
        style={{ "--c": props.courseId ? props.colours.get(props.courseId) : "transparent" } as CSSProperties}
        aria-hidden="true"
      />
      <label htmlFor="ask-course" className="visually-hidden">
        Course
      </label>
      <select
        id="ask-course"
        value={props.courseId ?? ""}
        onChange={(event) => {
          window.location.hash = askHref(event.target.value);
        }}
        data-testid="ask-course-select"
      >
        {props.courseId === null ? <option value="">Choose a course</option> : null}
        {props.courses.map((course) => (
          <option key={course.id} value={course.id}>
            {courseShortName(course.title)}
          </option>
        ))}
      </select>
      <ChevronDownIcon />
    </span>
  );
}

// Other questions waiting or answered, as text (rule 2). A one-course page
// also names a question asked for every course, or for a few courses.
function OtherCourses(props: {
  courses: readonly Course[];
  currentKey: string;
  state: AskState<HarnessResult>;
  colours: ReadonlyMap<string, string>;
}) {
  const named = new Map(props.courses.map((course) => [course.id, course]));
  const statusOf = (key: string) => {
    const entry = courseAsk(props.state, key);
    return entry.pending ? "Waiting" : entry.asked !== null ? "Answered" : null;
  };
  const others: { key: string; href: string; label: string; colour: string | undefined }[] = [];
  for (const course of props.courses) {
    if (course.id === props.currentKey) continue;
    const status = statusOf(course.id);
    if (!status) continue;
    others.push({
      key: course.id,
      href: askHref(course.id),
      label: `${courseShortName(course.title)}, ${status}`,
      colour: props.colours.get(course.id),
    });
  }
  if (props.currentKey !== "*") {
    const status = statusOf("*");
    if (status) {
      others.push({
        key: "*",
        href: askScopeHref(null),
        label: `All courses, ${status}`,
        colour: undefined,
      });
    }
  }
  for (const key of Object.keys(props.state.courses)) {
    if (!key.includes(",") || key === props.currentKey) continue;
    const status = statusOf(key);
    if (!status) continue;
    const ids = key.split(",");
    const courses = ids.flatMap((id) => {
      const course = named.get(id);
      return course ? [course] : [];
    });
    if (courses.length !== ids.length) continue;
    others.push({
      key,
      href: askScopeHref(ids[0] ?? null, ids.slice(1)),
      label: `${courses.map((course) => courseShortName(course.title)).join(", ")}, ${status}`,
      colour: props.colours.get(ids[0] ?? ""),
    });
  }
  if (others.length === 0) return null;
  return (
    <p className="ask-others" data-testid="ask-others-text">
      <span>Also asked:</span>
      {others.map((other) => (
        <a key={other.key} href={other.href} data-testid="ask-other-link">
          <span className="dot" style={{ "--c": other.colour } as CSSProperties} aria-hidden="true" />
          {other.label}
        </a>
      ))}
    </p>
  );
}

// The course's assignments and exams, read once per course: they give the
// example questions and the "dates differ" line.
function useCourseItems(api: AskApi, courseId: string | null): CourseItem[] {
  const [items, setItems] = useState<CourseItem[]>([]);
  useEffect(() => {
    if (!courseId) {
      setItems([]);
      return;
    }
    let live = true;
    void api.readConflicts(courseId).then((result) => {
      if (live && result.kind === "ok") setItems(courseItems(result.value.results));
    });
    return () => {
      live = false;
    };
  }, [api, courseId]);
  return items;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// The example shown in the empty box. Each one is typed a character at a
// time, held, cleared, and followed by a pause before the next. Under reduced
// motion each is shown whole and they change at the same pace. Nothing moves
// while the box has text, or when `typingMs` is 0.
type Phase = "typing" | "holding" | "pausing";

function useTypedExample(examples: readonly string[], active: boolean, typingMs: number) {
  const [state, setState] = useState<{ index: number; shown: number; phase: Phase }>({
    index: 0,
    shown: 0,
    phase: "typing",
  });
  const example = examples.length > 0 ? examples[state.index % examples.length] : "";
  const length = [...example].length;
  const running = active && typingMs > 0 && example !== "";
  const whole = !running || reducedMotion();
  useEffect(() => {
    if (!running) return;
    const next = (change: Partial<typeof state>, wait: number) =>
      setTimeout(() => setState((current) => ({ ...current, ...change })), wait);
    let timer: ReturnType<typeof setTimeout>;
    if (state.phase === "typing" && !whole && state.shown < length) {
      timer = next({ shown: state.shown + 1 }, typingMs);
    } else if (state.phase === "typing") {
      timer = next({ phase: "holding", shown: length }, whole ? typingMs * (HOLD_STEPS + PAUSE_STEPS) : 0);
    } else if (state.phase === "holding") {
      timer = next({ phase: "pausing", shown: 0 }, whole ? 0 : typingMs * HOLD_STEPS);
    } else {
      timer = next({ phase: "typing", shown: 0, index: state.index + 1 }, whole ? 0 : typingMs * PAUSE_STEPS);
    }
    return () => clearTimeout(timer);
  }, [running, whole, state, length, typingMs]);
  const text = whole ? example : state.phase === "pausing" ? "" : [...example].slice(0, state.shown).join("");
  return { example, text };
}

function ScopeControl(props: {
  courses: readonly Course[];
  scope: Exclude<AskScope, { kind: "missing" }>;
  colours: ReadonlyMap<string, string>;
}) {
  const primaryId = props.scope.primaryId;
  function choose(value: string) {
    window.location.hash = value === "" ? askScopeHref(null) : askScopeHref(value);
  }
  function toggle(courseId: string) {
    if (!primaryId) return;
    const also = props.scope.also.includes(courseId)
      ? props.scope.also.filter((id) => id !== courseId)
      : [...props.scope.also, courseId];
    window.location.hash = askScopeHref(primaryId, also);
  }
  const others = primaryId ? props.courses.filter((course) => course.id !== primaryId) : [];
  return (
    <>
      <span className="ask-course">
        <span
          className="dot"
          style={{ "--c": primaryId ? props.colours.get(primaryId) : "transparent" } as CSSProperties}
          aria-hidden="true"
        />
        <label htmlFor="ask-course" className="visually-hidden">
          Courses to read
        </label>
        <select id="ask-course" value={primaryId ?? ""} onChange={(event) => choose(event.target.value)} data-testid="ask-course-select">
          <option value="">All courses</option>
          {props.courses.map((course) => (
            <option key={course.id} value={course.id}>
              {courseShortName(course.title)}
            </option>
          ))}
        </select>
        <ChevronDownIcon />
      </span>
      {others.map((course) => (
        <label key={course.id} className="ask-also">
          <input
            type="checkbox"
            checked={props.scope.also.includes(course.id)}
            onChange={() => toggle(course.id)}
            data-testid="ask-course-also"
          />
          <span className="dot" style={{ "--c": props.colours.get(course.id) } as CSSProperties} aria-hidden="true" />
          {courseShortName(course.title)}
        </label>
      ))}
    </>
  );
}

function CourseAskView(props: {
  api: AskApi;
  ask: AskController;
  scope: Exclude<AskScope, { kind: "missing" }>;
  courses: readonly Course[];
  colours: ReadonlyMap<string, string>;
  today: string;
  tickMs: number;
  typingMs: number;
}) {
  const { ask, scope, today } = props;
  const one = scope.kind === "some" && scope.courses.length === 1;
  const primary = one ? (props.courses.find((course) => course.id === scope.primaryId) ?? null) : null;
  const name = primary ? courseShortName(primary.title) : "the selected courses";
  const entry = courseAsk(ask.state, scope.key);
  const box = useRef<HTMLTextAreaElement>(null);
  const items = useCourseItems(props.api, one ? scope.primaryId : null);
  const examples = useMemo(() => (one ? askExamples(items, today) : []), [one, items, today]);
  const empty = entry.draft === "";
  const typed = useTypedExample(examples, empty, props.typingMs);
  const ghost =
    typed.text ||
    (typed.example === "" ? (one ? `Ask about ${name}'s saved files` : "Ask about the courses you select") : "");
  const looking = one
    ? `Looking through ${name}'s files and writing an answer`
    : "Looking through the selected courses and writing an answer";

  function submit(event: FormEvent) {
    event.preventDefault();
    ask.send(scope.key, scope.courses);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter asks; Shift+Enter is a new line. Enter that ends an input-method
    // composition (Chinese, Japanese) only picks the characters.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      ask.send(scope.key, scope.courses);
      return;
    }
    // Tab takes the example only while the box is empty; otherwise Tab moves
    // focus as usual.
    if (event.key === "Tab" && !event.shiftKey && empty && typed.example !== "") {
      event.preventDefault();
      ask.type(scope.key, typed.example);
    }
  }

  return (
    <>
      <form className="ask-box" onSubmit={submit} data-testid="ask-question-form">
        <label htmlFor="ask-question" className="visually-hidden">
          Your question about {name}
        </label>
        <div className="ask-field">
          <textarea
            ref={box}
            id="ask-question"
            rows={2}
            value={entry.draft}
            onChange={(event) => ask.type(scope.key, event.target.value)}
            onKeyDown={onKeyDown}
            aria-describedby={typed.example ? "ask-example" : undefined}
            data-testid="ask-question-input"
          />
          {empty ? (
            <span className="ask-ghost" aria-hidden="true" data-testid="ask-example-text">
              {ghost}
            </span>
          ) : null}
        </div>
        <div className="ask-bar">
          <ScopeControl courses={props.courses} scope={scope} colours={props.colours} />
          {empty && typed.example ? (
            <span className="ask-tab" id="ask-example">
              <span className="visually-hidden">Example: {typed.example}. </span>
              <kbd>Tab</kbd> to use the example
            </span>
          ) : null}
          <span className="ask-spacer" />
          <button
            type="submit"
            className="button button-primary ask-send"
            disabled={entry.draft.trim() === ""}
            data-testid="ask-submit-button"
          >
            <SendIcon />
            Ask
          </button>
        </div>
      </form>
      {entry.pending ? (
        <p className="ask-hint" data-testid="ask-replace-text">
          Asking again replaces the question below.
        </p>
      ) : null}
      <OtherCourses courses={props.courses} currentKey={scope.key} state={ask.state} colours={props.colours} />

      {entry.pending ? (
        <Waiting ask={ask} entry={entry} looking={looking} tickMs={props.tickMs} />
      ) : entry.asked !== null ? (
        <Result
          api={props.api}
          courses={props.courses}
          course={primary}
          name={name}
          entry={entry}
          items={items}
          today={today}
          box={box}
        />
      ) : null}

      <p className="ask-note" data-testid="ask-note-text">
        <LockIcon />
        <span>
          {one
            ? `Answers come only from files saved in ${name}. Ask isn't saved; reloading the page clears it.`
            : "Answers come only from the courses you select. Ask isn't saved; reloading the page clears it."}
        </span>
      </p>
    </>
  );
}

// ---- One card: the question asked, then what came back ------------------------------

function Card(props: { question: string; testId: string; children: ReactNode }) {
  return (
    <section className="ask-card" aria-labelledby="ask-asked" data-testid={props.testId}>
      <div className="ask-card-head">
        <AskIcon />
        <div>
          <p className="ask-label" id="ask-asked">
            You asked
          </p>
          <p className="ask-question" data-testid="ask-question-text">
            {props.question}
          </p>
        </div>
      </div>
      <div className="ask-card-body">{props.children}</div>
    </section>
  );
}

function Waiting(props: { ask: AskController; entry: CourseAsk<HarnessResult>; looking: string; tickMs: number }) {
  const pending = props.entry.pending;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), props.tickMs);
    return () => clearInterval(timer);
  }, [props.tickMs]);
  if (!pending) return null;
  const since = props.ask.startedAt(pending.requestId) ?? now;
  return (
    <div className="ask-groups">
      <Card question={pending.question} testId="ask-waiting-region">
        <div className="ask-state">
          <ClockIcon />
          <div className="ask-state-text">
            {/* Announced once; the elapsed time is not, so a screen reader is
                not interrupted every second. */}
            <p className="ask-title" role="status">
              {props.looking}
              <span className="ask-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </p>
            <p className="ask-muted">
              On this laptop this can take a minute. You can switch pages or courses; the answer will be here when you
              come back.
            </p>
            <p className="ask-elapsed" data-testid="ask-elapsed-text">
              Waiting {elapsedLabel(now - since)}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Result(props: {
  api: AskApi;
  courses: readonly Course[];
  course: Course | null;
  name: string;
  entry: CourseAsk<HarnessResult>;
  items: readonly CourseItem[];
  today: string;
  box: RefObject<HTMLTextAreaElement | null>;
}) {
  const { api, course, name, entry } = props;
  const result = entry.answer;
  const asked = entry.asked ?? "";
  const showsEvidence = entry.error === null && (result?.status === "answer" || result?.status === "retrieval-only");

  let body: ReactNode = null;
  let sources: ReactNode = null;
  if (entry.error !== null) {
    body = (
      <>
        <StateHead tone="problem" title="Ask couldn't finish" />
        <p className="ask-muted" data-testid="ask-reason-text">
          {entry.error}
        </p>
        <p className="ask-muted">Your question is back in the box above. Press Ask to try again.</p>
      </>
    );
  } else if (result?.status === "answer") {
    body = (
      <>
        <h2 className="visually-hidden" data-testid="ask-status-text">
          Answer
        </h2>
        {result.text.trim() !== "" ? (
          <p className="ask-answer" data-testid="ask-answer-text">
            {result.text}
          </p>
        ) : null}
        {result.notes.length > 0 ? (
          <div className="ask-uncited" data-testid="ask-uncited-region">
            <p className="ask-label">Not from a file</p>
            <ul>
              {result.notes.map((note, index) => (
                <li key={`${index}:${note}`} data-testid="ask-uncited-text">
                  {note}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {result.citations.length === 0 && result.text.trim() === "" && course ? (
          <div className="ask-actions">
            <a className="button button-secondary" href={filesHref(course.id)} data-testid="ask-files-link">
              <CoursesIcon />
              Show all files
            </a>
          </div>
        ) : null}
        <p className="ask-model" data-testid="ask-model-text">
          <LaptopIcon />
          <span>Written by {result.model} on this laptop.</span>
        </p>
      </>
    );
    sources =
      result.citations.length > 0 ? (
        <CitedSources key={result.questionId} api={api} courses={props.courses} refs={result.citations} />
      ) : null;
  } else if (result?.status === "retrieval-only") {
    body = (
      <>
        <StateHead tone="info" title="No written answer: the local model isn't available" />
        <p className="ask-muted">
          Here are the passages in {name}'s files that match your question. Read them to find the answer.
        </p>
      </>
    );
    sources = (
      <FileList
        key={result.questionId}
        api={api}
        courses={props.courses}
        title="Passages that match"
        passages={result.passages}
        missing={0}
      />
    );
  } else if (result?.status === "no-evidence") {
    body = (
      <>
        <StateHead tone="search" title={`Nothing in ${name}'s saved files matches this question`} />
        <p className="ask-muted">Ask doesn't guess. Try words that appear in the files, or look through the course's files.</p>
        <div className="ask-actions">
          <a className="button button-secondary" href={course ? filesHref(course.id) : "#/courses"} data-testid="ask-files-link">
            <CoursesIcon />
            Show all files
          </a>
          <a className="button button-secondary" href="#/import" data-testid="ask-import-link">
            <ImportIcon />
            Import files
          </a>
        </div>
      </>
    );
  }

  return (
    <div className="ask-groups" data-testid="ask-result-region">
      <div className="ask-lead">
        {showsEvidence && course ? (
          <DatesDiffer course={course} name={name} items={props.items} today={props.today} />
        ) : null}
        <Card question={asked} testId="ask-card-region">
          {body}
        </Card>
      </div>
      {sources}
      <div>
        <button type="button" className="link-button ask-again" onClick={() => props.box.current?.focus()}>
          <AskIcon />
          Ask another question
        </button>
      </div>
    </div>
  );
}

function StateHead(props: { tone: "info" | "problem" | "search"; title: string }) {
  return (
    <h2 className="ask-title with-icon" data-testid="ask-status-text">
      {props.tone === "info" ? <InfoIcon /> : props.tone === "search" ? <SearchIcon /> : <StatusIcon tone="problem" />}
      <span>{props.title}</span>
    </h2>
  );
}

// Screen rule 18 from Ask: when the course's files give different dates for
// an item still ahead, one line just above the result links to where they are
// compared. It does not say the answer is affected; the route cannot tell.
function DatesDiffer(props: { course: Course; name: string; items: readonly CourseItem[]; today: string }) {
  const { course, today } = props;
  const items = props.items.filter((item) => differs(item) && nextDate(item, today) !== null);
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
            .map((item) => `${itemName(item.key)}: ${item.dates.map((group) => shortDay(group.value, today)).join(" or ")}`)
            .join("; ")}
          {rest > 0 ? `; and ${plural(rest, "more item", "more items")}` : ""}
        </span>
      </span>
      <span className="go">Check them</span>
    </a>
  );
}

// An answer's citations are ids; the quoted words come from `/passages`.
function CitedSources(props: { api: AskApi; courses: readonly Course[]; refs: EvidenceRef[] }) {
  const { api, refs } = props;
  const [load, setLoad] = useState<Load<{ items: FetchedPassage[]; missing: number }>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const byCourse = new Map<string, EvidenceRef[]>();
    for (const ref of refs) byCourse.set(ref.courseId, [...(byCourse.get(ref.courseId) ?? []), ref]);
    void Promise.all(
      [...byCourse].map(async ([courseId, group]) => {
        const result = await api.readPassages(courseId, group);
        return result.kind === "ok" ? result.value.items : null;
      }),
    ).then((groups) => {
      if (!live) return;
      if (groups.some((group) => group === null)) {
        setLoad({ state: "error", message: "The quoted words could not be read." });
        return;
      }
      const byId = new Map(
        groups.flatMap((group) => group ?? []).map((item) => [item.ref.passageId, item]),
      );
      const items = refs.flatMap((ref) => {
        const item = byId.get(ref.passageId);
        return item ? [item] : [];
      });
      setLoad({ state: "ready", value: { items, missing: refs.length - items.length } });
    });
    return () => {
      live = false;
    };
  }, [api, refs, attempt]);
  const title = "Sources this answer cites";
  if (load.state !== "ready") {
    return (
      <section className="ask-sources" aria-label={title} data-testid="ask-sources-region">
        <SourcesHead title={title} count={refs.length} files={null} />
        {load.state === "loading" ? (
          <Loading />
        ) : (
          <LoadProblem
            message={load.state === "error" ? load.message : "The quoted words could not be read."}
            onRetry={() => setAttempt((count) => count + 1)}
            testId="ask-sources-problem-region"
          />
        )}
      </section>
    );
  }
  return (
    <FileList api={api} courses={props.courses} title={title} passages={load.value.items} missing={load.value.missing} />
  );
}

function SourcesHead(props: { title: string; count: number; files: number | null }) {
  return (
    <div className="ask-sources-head">
      <h3>
        <FileIcon />
        {props.title} ({props.count})
      </h3>
      {props.files !== null ? <span>{plural(props.files, "file", "files")}</span> : null}
    </div>
  );
}

// One list of sources, a row per file. File names and saved dates come from
// the course's file list. Nothing is merged: two files that give two dates
// stay two rows.
function FileList(props: {
  api: AskApi;
  courses: readonly Course[];
  title: string;
  passages: readonly FetchedPassage[];
  missing: number;
}) {
  const { api } = props;
  const courseKey = [...new Set(props.passages.map((passage) => passage.ref.courseId))].join(",");
  const [files, setFiles] = useState<ReadonlyMap<string, StoredDocument> | null>(null);
  useEffect(() => {
    let live = true;
    const ids = courseKey === "" ? [] : courseKey.split(",");
    void Promise.all(
      ids.map(async (courseId) => {
        const result = await api.listCourseDocuments(courseId);
        return result.kind === "ok" ? result.value : [];
      }),
    ).then((groups) => {
      if (!live) return;
      setFiles(new Map(groups.flat().map((doc) => [doc.id, doc])));
    });
    return () => {
      live = false;
    };
  }, [api, courseKey]);
  const groups = passagesByFile(props.passages);
  const onlyId = courseKey.includes(",") || courseKey === "" ? null : courseKey;
  const only = onlyId ? props.courses.find((course) => course.id === onlyId) : null;
  return (
    <section className="ask-sources" aria-label={props.title} data-testid="ask-sources-region">
      <SourcesHead title={props.title} count={props.passages.length} files={groups.length} />
      {props.missing > 0 ? (
        <p className="ask-hint" data-testid="ask-missing-sources-text">
          {plural(props.missing, "cited passage is", "cited passages are")} no longer in{" "}
          {only ? `${only.title}'s files` : "the selected courses"}.
        </p>
      ) : null}
      {files === null ? (
        <Loading />
      ) : (
        <ul className="ask-files">
          {groups.map((group) => {
            const doc = files.get(group.documentId);
            const saved = doc ? savedDates(doc)[0] : null;
            const web = doc?.places?.[0]?.kind === "web";
            return (
              <li key={group.documentId} className="ask-file" data-testid="ask-file-region">
                {web ? <GlobeIcon /> : <FileIcon />}
                <div className="ask-file-text">
                  <p className="source-name">{doc ? documentName(doc) : "A file in this course"}</p>
                  {saved ? <p className="source-meta">{`${saved.label} ${saved.value}`}</p> : null}
                </div>
                <ol className="passages">
                  {group.passages.map((passage) => (
                    <Passage key={passage.ref.passageId} passage={passage} />
                  ))}
                </ol>
                <a
                  className="ask-open"
                  href={documentHref(group.passages[0].ref.courseId, group.documentId)}
                  data-testid="ask-open-link"
                >
                  Open your saved copy
                  <ArrowRightIcon />
                </a>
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
      <blockquote>
        <span className="passage-where">
          {passageWhere(passage.location)}
          {passage.complete ? "" : " · part of a longer passage"}
        </span>
        <span data-testid="ask-quote-text">{open || !start.cut ? passage.quote.trim() : start.text}</span>
      </blockquote>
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
