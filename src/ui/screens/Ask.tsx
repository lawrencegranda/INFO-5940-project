// The course Ask screen (plan Step 10, US-26; screen rules 5, 6, 7, 20, 21, 23).
//
// One question and one result, not a chat: the route answers once and keeps
// no conversation, so the page shows what was asked and what came back, and
// nothing earlier. The state lives in `ask-state.ts` and is held by the frame
// (`useAsk` in App.tsx), so each course set's draft, waiting question and last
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
//   that only say it is still working. No made-up steps. Mochi, the Ask buddy
//   (mochi.tsx), keeps the student company there and beside the answer and
//   the model-off card; it never names or counts a step;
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
import { buddyPose, Mochi, upcomingLine, useFirstShowing, useRotatingLine, waitingLines } from "../mochi.tsx";
import { courseColours } from "../course-colours.ts";
import {
  ArrowRightIcon,
  AskIcon,
  ChevronDownIcon,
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

// The unescaped route segment "every" is reserved for all courses.
// Escape its first letter when an actual course has that ID.
const coursePathPart = (id: string) => id === "every" ? "%65very" : encodeURIComponent(id);

export const askHref = (courseId?: string | null) =>
  courseId ? `#/ask/${coursePathPart(courseId)}` : "#/ask";

// Keep the original one-course and multi-course deep links. The first
// segment is only an encoding detail, never a primary course.
export function askCourseFromHash(hash: string): string | null {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/");
  if (parts[0] !== "ask" || !parts[1]) return null;
  return decodePart(parts[1]);
}

export type ActiveAskScope =
  | { kind: "all"; key: "*"; courses: null }
  | { kind: "some"; key: string; courses: string[] };
export type AskScope = ActiveAskScope | { kind: "missing"; id: string };

const ALL_COURSES: ActiveAskScope = { kind: "all", key: "*", courses: null };

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

// JSON avoids collisions between course IDs, commas and the all-courses
// sentinel. State is session-only, so old in-memory keys need no migration.
export function askScopeFromIds(ids: readonly string[], known: readonly string[]): AskScope {
  if (ids.length === 0) return { kind: "missing", id: "" };
  const missing = ids.find((id) => !known.includes(id));
  if (missing !== undefined) return { kind: "missing", id: missing };
  const courses = [...new Set(ids)].sort();
  return { kind: "some", key: JSON.stringify(courses), courses };
}

export function askScopeFromHash(hash: string, known: readonly string[]): AskScope | null {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/");
  if (parts[0] !== "ask" || !parts[1]) return null;
  if (parts[1] === "every") {
    return parts.length === 2 ? ALL_COURSES : { kind: "missing", id: parts.slice(2).join("/") };
  }
  const id = decodePart(parts[1]);
  if (parts.length === 2) return askScopeFromIds([id], known);
  if (parts[2] !== "with" || parts.length < 4) return { kind: "missing", id };
  return askScopeFromIds([id, ...parts.slice(3).map(decodePart)], known);
}

export function askScopeHref(firstId: string | null, also: readonly string[] = []): string {
  if (firstId === null) return "#/ask/every";
  const extra = [...new Set(also)].filter((id) => id !== firstId);
  const base = askHref(firstId);
  return extra.length === 0 ? base : `${base}/with/${extra.map(encodeURIComponent).join("/")}`;
}

export function askHrefForScope(scope: ActiveAskScope): string {
  return scope.kind === "all" ? askScopeHref(null) : askScopeHref(scope.courses[0], scope.courses.slice(1));
}

export function askScopeFromKey(key: string | null, known: readonly string[]): AskScope {
  if (key === null || key === "*") return ALL_COURSES;
  try {
    const ids: unknown = JSON.parse(key);
    if (Array.isArray(ids) && ids.every((id): id is string => typeof id === "string")) {
      return askScopeFromIds(ids, known);
    }
  } catch {
    // An invalid remembered selection must never silently become all courses.
  }
  return { kind: "missing", id: key };
}

export function toggleAskCourse(
  scope: ActiveAskScope | null,
  id: string,
  known: readonly string[],
): ActiveAskScope | null {
  if (!known.includes(id)) return scope;
  const selected = scope?.kind === "all" ? known : scope?.courses ?? [];
  if (selected.length === 1 && selected.includes(id)) return scope;
  const next = selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
  if (next.length === known.length) return ALL_COURSES;
  const result = askScopeFromIds(next, known);
  return result.kind === "some" ? result : scope;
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
  const scope = parsed ?? askScopeFromKey(ask.state.current, known);
  const colours = useMemo(() => courseColours(known), [known]);
  const heading = useHeadingFocus(props.focusHeading, courses.state !== "loading");

  // The screen shows one selection's entry; switching never touches the others.
  const { switchTo } = ask;
  const scopeKey = list.length > 0 && scope.kind !== "missing" ? scope.key : null;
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
      ) : scope.kind !== "missing" ? (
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
            A selected course is not in your library. Choose courses to continue.
          </p>
          <ScopeControl courses={list} scope={null} colours={colours} />
        </div>
      )}
    </Page>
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
  const known = props.courses.map((course) => course.id);
  for (const key of Object.keys(props.state.courses)) {
    if (key === props.currentKey) continue;
    const status = statusOf(key);
    if (!status) continue;
    const scope = askScopeFromKey(key, known);
    if (scope.kind === "missing") continue;
    if (scope.kind === "all") {
      others.push({ key, href: askHrefForScope(scope), label: `All courses, ${status}`, colour: undefined });
      continue;
    }
    const names = scope.courses.map((id) => courseShortName(named.get(id)!.title));
    others.push({
      key,
      href: askHrefForScope(scope),
      label: `${names.join(", ")}, ${status}`,
      colour: scope.courses.length === 1 ? props.colours.get(scope.courses[0]) : undefined,
    });
  }
  if (others.length === 0) return null;
  const links = others.map((other) => (
    <a key={other.key} href={other.href} data-testid="ask-other-link">
      {other.colour ? <span className="dot" style={{ "--c": other.colour } as CSSProperties} aria-hidden="true" /> : <CoursesIcon />}
      {other.label}
    </a>
  ));
  // One or two fit on a line. More would push the answer down, most of all on
  // a phone, so they wait behind one line that still says how many are waiting.
  if (others.length <= 2) {
    return (
      <p className="ask-others" data-testid="ask-others-text">
        <span>Also asked:</span>
        {links}
      </p>
    );
  }
  const waiting = others.filter((other) => other.label.endsWith(", Waiting")).length;
  return (
    <details className="ask-others ask-others-more" data-testid="ask-others-text">
      <summary data-testid="ask-others-summary">
        Also asked: {others.length} other questions{waiting > 0 ? `, ${waiting} waiting` : ""}
        <span className="ask-picker-chevron" aria-hidden="true"><ChevronDownIcon /></span>
      </summary>
      <div className="ask-others-list">{links}</div>
    </details>
  );
}

// The course's assignments and exams, read once per course: they give the
// example questions and the "dates differ" line.
const NO_ITEMS: CourseItem[] = [];

function useCourseItems(api: AskApi, courseId: string | null): CourseItem[] {
  const [loaded, setLoaded] = useState<{ id: string; items: CourseItem[] } | null>(null);
  useEffect(() => {
    if (!courseId) return;
    let live = true;
    void api.readConflicts(courseId).then((result) => {
      if (live && result.kind === "ok") setLoaded({ id: courseId, items: courseItems(result.value.results) });
    });
    return () => {
      live = false;
    };
  }, [api, courseId]);
  // Never show a previous course's examples while the new course is loading.
  return loaded && loaded.id === courseId ? loaded.items : NO_ITEMS;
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

// Tall enough for the select-all row, eight courses and the hint without
// scrolling; a shorter window still limits it to the space available.
const PICKER_MAX_HEIGHT = 480;

// The words of a course title after its code ("Applied Generative AI" for
// "INFO 5940 Applied Generative AI"), shown muted beside the code.
function courseTitleRest(title: string): string {
  const short = courseShortName(title);
  if (short === title.trim()) return "";
  const match = /^([A-Za-z]{2,6})\s*-?\s*(\d{3,5}[A-Za-z]?)\b[\s:\u2013\u2014-]*/.exec(title.trim());
  return match ? title.trim().slice(match[0].length) : "";
}

// The local model's notes may name a course by its id ("cs-4780"). Shown to
// the student, a known course id becomes its short name ("CS 4780"). Display
// only: the answer text and quotes from files are never rewritten.
export function withCourseNames(text: string, courses: readonly Course[]): string {
  let shown = text;
  for (const course of [...courses].sort((a, b) => b.id.length - a.id.length)) {
    if (course.id === "") continue;
    const id = course.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const name = courseShortName(course.title);
    shown = shown.replace(new RegExp(`(?<![\\p{L}\\p{N}_-])${id}(?![\\p{L}\\p{N}_-])`, "gu"), () => name);
  }
  return shown;
}

// A compact disclosure with native checkboxes; unlike a select or menu,
// every course has the same role and more than one can be checked.
function ScopeControl(props: {
  courses: readonly Course[];
  scope: ActiveAskScope | null;
  colours: ReadonlyMap<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState({ above: false, height: PICKER_MAX_HEIGHT });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const known = props.courses.map((course) => course.id);
  const selected = props.scope?.kind === "all" ? known : props.scope?.courses ?? [];
  const allChecked = known.length > 0 && selected.length === known.length;
  const mixed = selected.length > 0 && !allChecked;
  const single = props.scope?.kind === "some" && selected.length === 1
    ? props.courses.find((course) => course.id === selected[0])
    : undefined;
  const label = props.scope?.kind === "all" ? "All courses"
    : single ? courseShortName(single.title)
    : selected.length ? `${selected.length} courses selected` : "Choose courses";

  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = mixed;
  }, [open, mixed, props.scope]);

  useEffect(() => {
    if (!open) return;
    function fit() {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const useAbove = below < 240 && above > below;
      const height = Math.min(PICKER_MAX_HEIGHT, Math.max(44, useAbove ? above : below));
      setPlacement((old) => old.above === useAbove && old.height === height ? old : { above: useAbove, height });
    }
    // A click outside, or keyboard focus arriving anywhere outside (Tab past
    // the list, including after focus wraps round the page), closes the list.
    function outside(event: Event) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    fit();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit, true);
    };
  }, [open]);

  function choose(scope: ActiveAskScope) {
    window.location.hash = askHrefForScope(scope);
  }

  function toggle(id: string) {
    // Hash changes are asynchronous. Read the latest explicit selection
    // so two quick checkbox clicks cannot discard each other.
    const parsed = askScopeFromHash(window.location.hash, known);
    const current = parsed === null ? props.scope : parsed.kind === "missing" ? null : parsed;
    const next = toggleAskCourse(current, id, known);
    if (next !== null && next !== current) choose(next);
  }

  return (
    <div className="ask-picker" ref={root}>
      <button
        type="button"
        ref={trigger}
        className="ask-course"
        aria-label={`Courses to read: ${label}`}
        aria-expanded={open}
        aria-controls={open ? "ask-course-options" : undefined}
        onClick={() => setOpen((value) => !value)}
        data-testid="ask-course-select"
      >
        {single ? <span className="dot" style={{ "--c": props.colours.get(single.id) } as CSSProperties} aria-hidden="true" /> : <CoursesIcon />}
        <span className="ask-course-label">{label}</span>
        <span className="ask-picker-chevron" aria-hidden="true"><ChevronDownIcon /></span>
      </button>
      {open ? (
        <div
          id="ask-course-options"
          className={`ask-picker-popover${placement.above ? " above" : ""}`}
          style={{ maxHeight: placement.height }}
          role="group"
          aria-label="Courses to read"
          data-testid="ask-course-options"
        >
          <label className="ask-picker-row ask-picker-all">
            <input
              ref={selectAll}
              type="checkbox"
              checked={allChecked}
              aria-checked={mixed ? "mixed" : allChecked}
              onChange={() => choose(ALL_COURSES)}
              data-testid="ask-course-all"
            />
            <span>All courses ({known.length})</span>
          </label>
          {props.courses.map((course) => {
            const checked = selected.includes(course.id);
            // The last checked course stays in the Tab order and is read out
            // with the reason it cannot be cleared; toggleAskCourse ignores it.
            const locked = checked && selected.length === 1;
            const rest = courseTitleRest(course.title);
            return (
              <label className="ask-picker-row" key={course.id} title={course.title}>
                <input
                  type="checkbox"
                  checked={checked}
                  aria-disabled={locked ? true : undefined}
                  aria-describedby={locked ? "ask-course-minimum" : undefined}
                  onChange={() => toggle(course.id)}
                  data-testid="ask-course-option"
                />
                <span className="dot" style={{ "--c": props.colours.get(course.id) } as CSSProperties} aria-hidden="true" />
                <span className="ask-picker-name">
                  <span className="ask-picker-code">{courseShortName(course.title)}</span>
                  {rest ? <>{" "}<span className="ask-picker-title">{rest}</span></> : null}
                </span>
              </label>
            );
          })}
          <p className="ask-picker-hint" id="ask-course-minimum">Choose at least one course.</p>
        </div>
      ) : null}
    </div>
  );
}

function CourseAskView(props: {
  api: AskApi;
  ask: AskController;
  scope: ActiveAskScope;
  courses: readonly Course[];
  colours: ReadonlyMap<string, string>;
  today: string;
  tickMs: number;
  typingMs: number;
}) {
  const { ask, scope, today } = props;
  const one = scope.kind === "some" && scope.courses.length === 1;
  const single = scope.kind === "some" && one ? (props.courses.find((course) => course.id === scope.courses[0]) ?? null) : null;
  const name = single ? courseShortName(single.title) : "the selected courses";
  const entry = courseAsk(ask.state, scope.key);
  const box = useRef<HTMLTextAreaElement>(null);
  const items = useCourseItems(props.api, single?.id ?? null);
  const examples = useMemo(() => (one ? askExamples(items, today) : []), [one, items, today]);
  const empty = entry.draft === "";
  const typed = useTypedExample(examples, empty, props.typingMs);
  const ghost =
    typed.text ||
    (typed.example === "" ? (one ? `Ask about ${name}'s saved files` : "Ask about the courses you select") : "");
  const looking = one
    ? `Looking through ${name}'s files and writing an answer`
    : "Looking through the selected courses and writing an answer";
  // Mochi wears the course's colour; with several courses, the accent.
  const colour = single ? props.colours.get(single.id) : undefined;
  const place = one ? `${name}'s files` : "the selected courses";
  const upcoming = useMemo(() => (one ? upcomingLine(items, today) : null), [one, items, today]);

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
        <Waiting
          ask={ask}
          entry={entry}
          looking={looking}
          tickMs={props.tickMs}
          colour={colour}
          place={place}
          upcoming={upcoming}
        />
      ) : entry.asked !== null ? (
        <Result
          api={props.api}
          courses={props.courses}
          course={single}
          name={name}
          entry={entry}
          items={items}
          today={today}
          box={box}
          colour={colour}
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

function Waiting(props: {
  ask: AskController;
  entry: CourseAsk<HarnessResult>;
  looking: string;
  tickMs: number;
  colour: string | undefined;
  place: string;
  upcoming: string | null;
}) {
  const pending = props.entry.pending;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), props.tickMs);
    return () => clearInterval(timer);
  }, [props.tickMs]);
  const since = (pending ? props.ask.startedAt(pending.requestId) : undefined) ?? now;
  // After 30 s Mochi runs in its wheel, so a long wait doesn't look stuck.
  const pose = buddyPose(now - since);
  const lines = useMemo(() => waitingLines(pose, props.place, props.upcoming), [pose, props.place, props.upcoming]);
  const line = useRotatingLine(lines);
  if (!pending) return null;
  return (
    <div className="ask-groups">
      <Card question={pending.question} testId="ask-waiting-region">
        <div className="ask-state with-buddy">
          <Mochi pose={pose} colour={props.colour} />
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
            <p className="ask-muted">On this laptop this can take a minute.</p>
            {/* Not a live region: only the title above is announced. */}
            <p className={`ask-muted ask-buddy-line${line.out ? " is-out" : ""}`} data-testid="ask-buddy-line">
              {line.text}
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
  colour: string | undefined;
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
      <div className="ask-state with-buddy is-answer">
        <AnswerBuddy questionId={result.questionId} colour={props.colour} />
        <div className="ask-state-text">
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
                    {withCourseNames(note, props.courses)}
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
          {result.model !== "none" ? (
            <p className="ask-model" data-testid="ask-model-text">
              <LaptopIcon />
              <span>Written by {result.model} on this laptop.</span>
            </p>
          ) : null}
        </div>
      </div>
    );
    sources =
      result.citations.length > 0 ? (
        <CitedSources key={result.questionId} api={api} courses={props.courses} refs={result.citations} />
      ) : null;
  } else if (result?.status === "retrieval-only") {
    const preview = "preview" in result && result.preview;
    body = (
      <div className="ask-state with-buddy">
        <Mochi pose="napping" colour={props.colour} />
        <div className="ask-state-text">
          <StateHead tone="info" title="No written answer" />
          <p className="ask-muted">{result.reason}</p>
          <p className="ask-muted">
            {preview
              ? "Here are the opening passages from the file you named."
              : `Mochi is napping. Here are the passages in ${name}'s files that match your question. Read them to find the answer.`}
          </p>
        </div>
      </div>
    );
    sources = (
      <FileList
        key={result.questionId}
        api={api}
        courses={props.courses}
        title={preview ? "Preview of the named file" : "Passages that match"}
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

// Mochi holds the answer up; it hops only the first time that answer is shown.
function AnswerBuddy(props: { questionId: string; colour: string | undefined }) {
  const first = useFirstShowing(props.questionId);
  return <Mochi pose="holding" hop={first} colour={props.colour} />;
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
  const courseIds = [...new Set(props.passages.map((passage) => passage.ref.courseId))];
  const courseKey = JSON.stringify(courseIds);
  const [files, setFiles] = useState<ReadonlyMap<string, StoredDocument> | null>(null);
  useEffect(() => {
    let live = true;
    const ids = JSON.parse(courseKey) as string[];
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
  const onlyId = courseIds.length === 1 ? courseIds[0] : null;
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
            const saved = doc ? savedDates(doc, todayDay())[0] : null;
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
