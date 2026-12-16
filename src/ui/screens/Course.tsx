// Courses screen (plan Step 7, mockup 5.1). Built around assignments and
// exams, not files: the Courses home shows "Coming up" across every course,
// one course's page shows it for that course, the check page shows every
// saved file that dates one item, and the files page lists the course's files
// with word search. One saved file opens in `CourseDocument` (Document.tsx).
// Screen rules 5, 11, and 14 to 22; the design and its reasons are in
// `course-page-journey.md`.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import type { Course, LibraryApi, SearchHit, StoredDocument, StoredFact } from "../api.ts";
import { courseColours } from "../course-colours.ts";
import { takeNote } from "../leave-note.ts";
import { ChevronRight, DeadlineIcon, ExamIcon, SearchIcon } from "../icons.tsx";
import {
  claimDocuments,
  courseItems,
  courseShortName,
  dayHeading,
  dayLabel,
  differs,
  documentName,
  fileSource,
  howFar,
  isDay,
  itemName,
  jobView,
  longDay,
  nextDate,
  plural,
  quoteExcerpt,
  searchableName,
  searchWords,
  shortDay,
  siteName,
  snippet,
  todayDay,
  webPlace,
  weekTab,
  WEEK_TABS,
  writtenIn,
  type CourseItem,
  type WeekTab,
} from "../view.ts";
import {
  CourseDocument,
  courseHref,
  coursesHref,
  Crumbs,
  documentHref,
  filesHref,
  itemHref,
  Loading,
  LoadProblem,
  Page,
  POLL_MS,
  StatusIcon,
  useHeadingFocus,
  type Load,
} from "./Document.tsx";

export type CoursesApi = Pick<
  LibraryApi,
  | "listCourses"
  | "listCourseDocuments"
  | "readConflicts"
  | "searchText"
  | "editMetadata"
  | "readDocument"
  | "readHistory"
  | "readOriginal"
  | "readDocumentPassages"
  | "retryJob"
  | "removeDocument"
  | "readMergeCandidates"
  | "mergeDocument"
  | "dismissNotice"
> & {
  createCourses?: LibraryApi["createCourses"];
};

type Fact = StoredFact;
type Item = CourseItem<Fact>;

// ---- Routes ---------------------------------------------------------------------

export type CourseRoute =
  | { kind: "home" }
  | { kind: "course"; courseId: string }
  | { kind: "item"; courseId: string; item: string }
  | { kind: "files"; courseId: string }
  | { kind: "document"; courseId: string; documentId: string; item: string | null };

// `#/courses`, `#/courses/<course>`, `#/courses/<course>/items/<item>`,
// `#/courses/<course>/files`, and `#/courses/<course>/documents/<document>`
// with an optional `?item=<item>`. Ids are percent-encoded. Anything else
// under `#/courses` is the Courses home.
export function courseRoute(hash: string): CourseRoute {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").map(decodePart);
  if (parts[0] !== "courses" || !parts[1]) return { kind: "home" };
  const courseId = parts[1];
  if (parts[2] === "documents" && parts[3]) {
    const item = new URLSearchParams(query).get("item");
    return { kind: "document", courseId, documentId: parts[3], item: item || null };
  }
  if (parts[2] === "items" && parts[3]) return { kind: "item", courseId, item: parts[3] };
  if (parts[2] === "files") return { kind: "files", courseId };
  return { kind: "course", courseId };
}

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function Courses(props: {
  api: CoursesApi;
  route: CourseRoute;
  focusHeading: boolean;
  pollMs?: number;
  today?: string;
  onCoursesChanged?: (courses: Course[]) => void;
}) {
  const { route } = props;
  const today = props.today ?? todayDay();
  const pollMs = props.pollMs ?? POLL_MS;
  // A new key per page, so each page starts from its own state.
  const shared = {
    api: props.api,
    focusHeading: props.focusHeading,
    pollMs,
    today,
    onCoursesChanged: props.onCoursesChanged,
  };
  switch (route.kind) {
    case "home":
      return <CoursesHome key="home" {...shared} />;
    case "course":
      return <CoursePage key={`course:${route.courseId}`} courseId={route.courseId} {...shared} />;
    case "item":
      return (
        <CheckPage
          key={`item:${route.courseId}:${route.item}`}
          courseId={route.courseId}
          item={route.item}
          {...shared}
        />
      );
    case "files":
      return <FilesPage key={`files:${route.courseId}`} courseId={route.courseId} {...shared} />;
    case "document":
      return (
        <CourseDocument
          key={`document:${route.courseId}:${route.documentId}`}
          api={props.api}
          courseId={route.courseId}
          documentId={route.documentId}
          item={route.item}
          focusHeading={props.focusHeading}
          pollMs={pollMs}
          today={today}
        />
      );
  }
}

type PageProps = {
  api: CoursesApi;
  focusHeading: boolean;
  pollMs: number;
  today: string;
  onCoursesChanged?: (courses: Course[]) => void;
};

// ---- Remembered views -------------------------------------------------------------
// The chosen tab, opened lists, and the files search stay for the page visit,
// so coming back from a check page does not lose them. A reload clears them.

const remembered = {
  tab: new Map<string, WeekTab>(),
  query: new Map<string, string>(),
};

export function forgetCourseViews(): void {
  remembered.tab.clear();
  remembered.query.clear();
}

// ---- Reading a course ------------------------------------------------------------

type CourseDates = {
  course: Course;
  colour: string;
  documents: StoredDocument[];
  items: Item[];
  // Files whose dates are not found yet: still being read, or a facts build
  // that is still running.
  checking: number;
  // A finished build that saved nothing. This does not keep the page polling.
  missing: number;
};

type CourseRead =
  | { kind: "ok"; value: CourseDates }
  | { kind: "not-found" }
  | { kind: "error"; message: string };

async function readCourse(api: CoursesApi, course: Course, colour: string): Promise<CourseRead> {
  const [documents, conflicts] = await Promise.all([
    api.listCourseDocuments(course.id),
    api.readConflicts(course.id),
  ]);
  if (documents.kind === "not-found" || conflicts.kind === "not-found") return { kind: "not-found" };
  if (documents.kind !== "ok") return { kind: "error", message: problemText(documents) };
  if (conflicts.kind !== "ok") return { kind: "error", message: problemText(conflicts) };
  const checking = new Set(conflicts.value.factsBuilding);
  for (const document of documents.value) {
    if (document.jobs.some((job) => job.kind === "text-read" && job.status === "pending")) {
      checking.add(document.id);
    }
  }
  const missing = conflicts.value.notBuilt.filter((entry) => !checking.has(entry.documentId)).length;
  return {
    kind: "ok",
    value: {
      course,
      colour,
      documents: documents.value,
      items: courseItems(conflicts.value.results),
      checking: checking.size,
      missing,
    },
  };
}

function problemText(result: { kind: string; message?: string }): string {
  return result.kind === "error" && result.message
    ? result.message
    : "The library could not read this course.";
}

// Reloads on an interval while files are still being checked for dates.
function usePolling(active: boolean, pollMs: number, reload: () => void, tick: unknown) {
  useEffect(() => {
    if (!active || pollMs <= 0) return;
    const timer = setTimeout(reload, pollMs);
    return () => clearTimeout(timer);
  }, [active, pollMs, reload, tick]);
}

// One course with every course in order, so its colour matches the panel.
function useCourse(api: CoursesApi, courseId: string, pollMs: number) {
  const [load, setLoad] = useState<Load<{ courses: Course[]; data: CourseDates }>>({
    state: "loading",
  });
  const alive = useRef(true);
  const reload = useCallback(async () => {
    const courses = await api.listCourses();
    if (!alive.current) return;
    if (courses.kind !== "ok") {
      setLoad({ state: "error", message: problemText(courses) });
      return;
    }
    const index = courses.value.findIndex((course) => course.id === courseId);
    if (index < 0) {
      setLoad({ state: "not-found" });
      return;
    }
    const colour = courseColours(courses.value.map((entry) => entry.id)).get(courseId)!;
    const read = await readCourse(api, courses.value[index], colour);
    if (!alive.current) return;
    if (read.kind === "ok") setLoad({ state: "ready", value: { courses: courses.value, data: read.value } });
    else if (read.kind === "not-found") setLoad({ state: "not-found" });
    else setLoad({ state: "error", message: read.message });
  }, [api, courseId]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const checking = load.state === "ready" && load.value.data.checking > 0;
  usePolling(checking, pollMs, () => void reload(), load);
  return { load, retry: () => {
    setLoad({ state: "loading" });
    void reload();
  } };
}

// ---- "Coming up" rows (screen rule 17) ------------------------------------------

type AgendaRow = {
  id: string;
  course: Course;
  colour: string;
  item: string;
  exam: boolean;
  date: string;
  differs: boolean;
  place: string | null;
  where: string;
};

// One row per item and date. An item whose files differ has a row on each
// date its files give. Only real calendar days are placed; nothing is guessed.
function agendaRows(data: CourseDates): AgendaRow[] {
  const byId = new Map(data.documents.map((document) => [document.id, document]));
  const rows: AgendaRow[] = [];
  for (const item of data.items) {
    for (const group of item.dates) {
      if (!isDay(group.value)) continue;
      rows.push({
        id: `${data.course.id}\u0000${item.key}\u0000${group.value}`,
        course: data.course,
        colour: data.colour,
        item: item.key,
        exam: item.exam,
        date: group.value,
        differs: differs(item),
        place: item.places.length === 1 ? item.places[0].value : null,
        where: writtenIn(
          claimDocuments(group.claims).map((entry) => byId.get(entry.documentId) ?? null),
        ),
      });
    }
  }
  return rows;
}

function byDate(left: AgendaRow, right: AgendaRow): number {
  return (
    compare(left.date, right.date) ||
    compare(courseShortName(left.course.title), courseShortName(right.course.title)) ||
    compare(itemName(left.item), itemName(right.item))
  );
}

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function courseStyle(colour: string): CSSProperties {
  return { "--c": colour } as CSSProperties;
}

function AgendaRowLink(props: { row: AgendaRow; across: boolean }) {
  const { row } = props;
  const kindWord = row.exam ? <strong className="exam-word">Exam</strong> : <span>Due</span>;
  return (
    <li>
      <a className="agenda-row" href={itemHref(row.course.id, row.item)} data-testid="agenda-row-link">
        <span className="kind-icon" style={courseStyle(row.colour)}>
          {row.exam ? <ExamIcon /> : <DeadlineIcon />}
        </span>
        <span className="agenda-main">
          <span className="agenda-name">{itemName(row.item)}</span>
          <span className="agenda-kind">
            {props.across ? (
              <span className="course-tag" style={courseStyle(row.colour)}>
                {courseShortName(row.course.title)}
              </span>
            ) : null}
            {row.differs ? (
              <>
                <StatusIcon tone="problem" />
                <span>
                  {kindWord}, but your files differ
                </span>
              </>
            ) : (
              <>
                {kindWord}
                {row.exam && row.place ? <span>{row.place}</span> : null}
              </>
            )}
          </span>
        </span>
        <span className="agenda-from">In {row.where}</span>
        <ChevronRight />
      </a>
    </li>
  );
}

function DayList(props: { rows: readonly AgendaRow[]; across: boolean; today: string }) {
  const days = [...new Set(props.rows.map((row) => row.date))];
  return (
    <div className="agenda">
      {days.map((day) => (
        <section className="day" key={day} aria-label={longDay(day, props.today)}>
          <div className="day-head">
            <h3 className="day-name">{dayHeading(day, props.today)}</h3>
            <span className="day-date">{shortDay(day, props.today)}</span>
          </div>
          <ul>
            {props.rows
              .filter((row) => row.date === day)
              .map((row) => (
                <AgendaRowLink key={row.id} row={row} across={props.across} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// The underline under the chosen tab slides to it (screen rule 21). It is
// placed without moving when the page first draws and when the window is
// resized; with reduced motion the stylesheet turns the slide off.
function WeekTabs(props: {
  active: WeekTab;
  counts: Record<WeekTab, number>;
  onChoose: (tab: WeekTab) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const prevActive = useRef<WeekTab | null>(null);

  const place = useCallback((animate: boolean) => {
    const strip = box.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const underline = line.current;
    if (!strip || !chosen || !underline) return;
    if (strip.scrollWidth > strip.clientWidth) {
      const left = chosen.offsetLeft;
      const right = left + chosen.offsetWidth;
      if (left < strip.scrollLeft) {
        strip.scrollTo({ left, behavior: "auto" });
      } else if (right > strip.scrollLeft + strip.clientWidth) {
        strip.scrollTo({ left: right - strip.clientWidth, behavior: "auto" });
      }
    }
    if (!animate) underline.style.transition = "none";
    underline.style.setProperty("--x", `${chosen.offsetLeft}px`);
    underline.style.setProperty("--w", `${chosen.offsetWidth}px`);
    if (!animate) {
      void underline.offsetWidth;
      underline.style.transition = "";
    }
  }, []);

  useLayoutEffect(() => {
    const animate = prevActive.current !== null && prevActive.current !== props.active;
    prevActive.current = props.active;
    place(animate);
  }, [
    props.active,
    props.counts.this,
    props.counts.next,
    props.counts.later,
    props.counts.past,
    place,
  ]);

  useEffect(() => {
    const onResize = () => place(false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [place]);

  return (
    <div className="tabs filters" role="group" aria-label="When" ref={box}>
      {WEEK_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="filter"
          aria-pressed={props.active === tab.id}
          onClick={() => props.onChoose(tab.id)}
          data-testid={`week-${tab.id}-button`}
        >
          {tab.label} <span className="count">{props.counts[tab.id].toLocaleString("en-US")}</span>
        </button>
      ))}
      <span className="tab-line" aria-hidden="true" ref={line} />
    </div>
  );
}

const EMPTY_WHEN: Record<WeekTab, string> = {
  this: "this week",
  next: "next week",
  later: "after next week",
  past: "in the past",
};

function ComingUp(props: {
  viewKey: string;
  rows: readonly AgendaRow[];
  across: boolean;
  today: string;
  // Said when no saved file gives any date.
  empty: string;
}) {
  const { viewKey, today, across } = props;
  const [tab, setTab] = useState(() => remembered.tab.get(viewKey) ?? "this");

  useEffect(() => {
    remembered.tab.set(viewKey, tab);
  }, [viewKey, tab]);

  const head = (tabs?: ReactNode) => (
    <div className="section-head">
      <h2 className="section-title" id={`${viewKey}-coming-title`}>
        Coming up
      </h2>
      {tabs}
    </div>
  );

  const sorted = [...props.rows].sort(byDate);
  if (sorted.length === 0) {
    return (
      <section aria-labelledby={`${viewKey}-coming-title`}>
        {head()}
        <p className="quiet" role="status" data-testid="coming-up-empty">
          {props.empty}
        </p>
      </section>
    );
  }

  const by: Record<WeekTab, AgendaRow[]> = { this: [], next: [], later: [], past: [] };
  for (const row of sorted) by[weekTab(row.date, today)].push(row);
  by.past.reverse();
  const counts = { this: by.this.length, next: by.next.length, later: by.later.length, past: by.past.length };

  let list: ReactNode;
  if (by[tab].length > 0) {
    list = <DayList rows={by[tab]} across={across} today={today} />;
  } else {
    // Screen rule 17: an empty tab says so and links the next item.
    const after = sorted.find((row) => {
      const at = weekTab(row.date, today);
      return tab === "this" ? at === "next" || at === "later" : tab === "next" ? at === "later" : false;
    });
    list = (
      <div className="quiet-box" data-testid="coming-up-empty-tab">
        <p className="quiet-title">
          Nothing due {EMPTY_WHEN[tab]}
          {across ? " in any course" : ""}
        </p>
        {after ? (
          <p>
            Next is{" "}
            <a href={itemHref(after.course.id, after.item)} data-testid="coming-up-next-link">
              {itemName(after.item)}
            </a>
            {across ? ` in ${courseShortName(after.course.title)}` : ""} on {longDay(after.date, today)}.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <section aria-labelledby={`${viewKey}-coming-title`}>
      {head(<WeekTabs active={tab} counts={counts} onChoose={setTab} />)}
      {list}
      <p className="foot">
        Only dates written in files you saved. A change posted somewhere you didn't save won't show
        here.
      </p>
    </section>
  );
}

// ---- Dates that differ (screen rule 18) ----------------------------------------

type Differing = { data: CourseDates; item: Item; next: string };

function differing(data: readonly CourseDates[], today: string): Differing[] {
  const list: Differing[] = [];
  for (const course of data) {
    for (const item of course.items) {
      const next = nextDate(item, today);
      if (differs(item) && next) list.push({ data: course, item, next });
    }
  }
  return list.sort(
    (left, right) =>
      compare(left.next, right.next) ||
      compare(courseShortName(left.data.course.title), courseShortName(right.data.course.title)) ||
      compare(itemName(left.item.key), itemName(right.item.key)),
  );
}

const CALLOUT_LIMIT = 3;

function Callouts(props: { list: readonly Differing[]; across: boolean; today: string }) {
  const [all, setAll] = useState(false);
  const firstNew = useRef<HTMLAnchorElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    // Opening moves focus to the first item it showed; closing leaves focus
    // on the button, which stays where it was.
    if (all && opened.current) firstNew.current?.focus();
  }, [all]);
  if (props.list.length === 0) return null;
  const shown = all ? props.list : props.list.slice(0, CALLOUT_LIMIT);
  return (
    <div className="callouts" id="differing-list" data-testid="differing-region">
      {shown.map(({ data, item }, index) => (
        <a
          key={`${data.course.id}:${item.key}`}
          ref={index === CALLOUT_LIMIT ? firstNew : undefined}
          className="callout"
          href={itemHref(data.course.id, item.key)}
          data-testid="differing-link"
        >
          <StatusIcon tone="problem" />
          <span className="callout-text">
            <strong>
              {props.across ? `${courseShortName(data.course.title)}, ` : ""}
              {itemName(item.key)}: your files give {item.dates.length} dates
            </strong>
            <span>{item.dates.map((group) => shortDay(group.value, props.today)).join(" or ")}</span>
          </span>
          <span className="go">Compare files</span>
        </a>
      ))}
      {props.list.length > CALLOUT_LIMIT ? (
        <p className="callout-more">
          <button
            type="button"
            className="link-button"
            aria-expanded={all}
            aria-controls="differing-list"
            onClick={() => {
              opened.current = true;
              setAll((open) => !open);
            }}
            data-testid="differing-all-button"
          >
            {all ? "Show fewer" : `Show all ${props.list.length} items with different dates`}
          </button>
        </p>
      ) : null}
    </div>
  );
}

function CheckingNote(props: { count: number }) {
  if (props.count === 0) return null;
  return (
    <p className="rail-note" data-testid="checking-note">
      <StatusIcon tone="waiting" />
      <span>
        Still checking {plural(props.count, "file", "files")} for dates. Their dates show up here
        when the check is done.
      </span>
    </p>
  );
}

function MissingDatesNote(props: { count: number }) {
  if (props.count === 0) return null;
  return (
    <p className="rail-note" data-testid="dates-not-found-note">
      <StatusIcon tone="problem" />
      <span>
        Dates not found in {plural(props.count, "file", "files")}. Open a file and choose Re-extract.
      </span>
    </p>
  );
}

// ---- Courses home ------------------------------------------------------------------

type HomeData = {
  courses: Course[];
  read: CourseDates[];
  failed: Array<{ course: Course; message: string }>;
};

function CoursesHome(props: PageProps) {
  const { api, today, pollMs } = props;
  const [load, setLoad] = useState<Load<HomeData>>({ state: "loading" });
  const alive = useRef(true);
  const reloadSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current;
    const courses = await api.listCourses();
    if (!alive.current || reloadSeq.current !== seq) return;
    if (courses.kind !== "ok") {
      setLoad({ state: "error", message: problemText(courses) });
      return;
    }
    const colours = courseColours(courses.value.map((course) => course.id));
    const reads = await Promise.all(
      courses.value.map((course) => readCourse(api, course, colours.get(course.id)!)),
    );
    if (!alive.current || reloadSeq.current !== seq) return;
    const read: CourseDates[] = [];
    const failed: HomeData["failed"] = [];
    reads.forEach((result, index) => {
      if (result.kind === "ok") read.push(result.value);
      // A course removed between the two reads is left out.
      else if (result.kind === "error") failed.push({ course: courses.value[index], message: result.message });
    });
    setLoad({ state: "ready", value: { courses: courses.value, read, failed } });
  }, [api]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const [createOpen, setCreateOpen] = useState(false);
  const createTrigger = useRef<HTMLButtonElement>(null);
  const pendingRestoreFocus = useRef(false);

  const checking =
    load.state === "ready" ? load.value.read.reduce((sum, course) => sum + course.checking, 0) : 0;
  const missing =
    load.state === "ready" ? load.value.read.reduce((sum, course) => sum + course.missing, 0) : 0;
  usePolling(checking > 0, pollMs, () => void reload(), load);
  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");

  const title = (
    <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="courses-heading">
      Courses
    </h1>
  );

  useEffect(() => {
    if (!createOpen && pendingRestoreFocus.current && createTrigger.current) {
      pendingRestoreFocus.current = false;
      createTrigger.current.focus();
    }
  }, [createOpen, load]);

  function closeCreateModal() {
    pendingRestoreFocus.current = true;
    setCreateOpen(false);
  }

  function handleCreated(nextCourses: Course[]) {
    pendingRestoreFocus.current = true;
    setCreateOpen(false);
    props.onCoursesChanged?.(nextCourses);
    void reload();
  }

  if (load.state === "loading") {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (load.state !== "ready") {
    return (
      <Page>
        <div className="head">{title}</div>
        <LoadProblem
          message={load.state === "error" ? load.message : "The library could not read your courses."}
          onRetry={() => {
            setLoad({ state: "loading" });
            void reload();
          }}
          testId="courses-load-problem"
        />
      </Page>
    );
  }

  const { courses, read, failed } = load.value;
  const modal = createOpen ? (
    <CreateCoursesModal
      api={api}
      existingCourses={courses}
      onClose={closeCreateModal}
      onCreated={handleCreated}
    />
  ) : null;

  if (courses.length === 0) {
    return (
      <Page>
        <div className="head">{title}</div>
        <div className="empty" data-testid="courses-empty">
          <p className="empty-title">No courses yet</p>
          <p className="muted">
            Create empty courses now, or import files into a course from Import or Inbox. Their
            deadlines and exam dates show up here.
          </p>
          <div className="empty-actions">
            <button
              ref={createTrigger}
              type="button"
              className="button button-primary"
              data-testid="create-courses-button"
              onClick={() => setCreateOpen(true)}
            >
              Create courses
            </button>
            <a className="button button-secondary" href="#/import">
              Import files
            </a>
          </div>
        </div>
        {modal}
      </Page>
    );
  }

  const byCourse = new Map(read.map((course) => [course.course.id, course]));
  const colours = courseColours(courses.map((course) => course.id));
  const rail = (
    <>
      <section className="rail-part" aria-labelledby="home-courses-title">
        <h2 className="rail-title" id="home-courses-title">
          Your courses
        </h2>
        <ul className="course-list">
          {courses.map((course) => {
            const files = byCourse.get(course.id)?.documents.length;
            return (
              <li key={course.id}>
                <a
                  className="course-row"
                  href={courseHref(course.id)}
                  style={courseStyle(colours.get(course.id)!)}
                  data-testid="course-link"
                >
                  <span className="dot" aria-hidden="true" />
                  <span className="course-row-text">
                    <span>{course.title}</span>
                    <span className="sub">
                      {files === undefined
                        ? "Couldn't read its files"
                        : files > 0
                          ? plural(files, "file", "files")
                          : "No files yet"}
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>
      {checking > 0 ? (
        <section className="rail-part">
          <CheckingNote count={checking} />
        </section>
      ) : null}
      {missing > 0 ? (
        <section className="rail-part">
          <MissingDatesNote count={missing} />
        </section>
      ) : null}
    </>
  );

  return (
    <Page rail={rail}>
      <div className="head">
        <div className="head-row">
          {title}
          <button
            ref={createTrigger}
            type="button"
            className="button button-secondary"
            data-testid="create-courses-button"
            onClick={() => setCreateOpen(true)}
          >
            Create courses
          </button>
        </div>
        <p className="head-sub">
          <span>Deadlines and exams from every course you saved files for</span>
        </p>
      </div>
      {failed.length > 0 ? (
        <div className="head-problem">
          <LoadProblem
            message={`Couldn't read the dates for ${failed
              .map((entry) => courseShortName(entry.course.title))
              .join(", ")}. ${failed[0].message}`}
            onRetry={() => void reload()}
            testId="courses-course-problem"
          />
        </div>
      ) : null}
      <Callouts list={differing(read, today)} across today={today} />
      <ComingUp
        viewKey="all"
        rows={read.flatMap(agendaRows)}
        across
        today={today}
        empty={
          checking > 0
            ? `Checking ${plural(checking, "file", "files")} for deadlines and exam dates.`
            : "No deadlines or exam dates in your saved files yet. Saving each course's syllabus usually helps."
        }
      />
      {modal}
    </Page>
  );
}

type CourseRowDraft = {
  key: number;
  title: string;
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

function CreateCoursesModal(props: {
  api: CoursesApi;
  existingCourses: readonly Course[];
  onClose: () => void;
  onCreated: (courses: Course[]) => void;
}) {
  const titleId = useId();
  const subtitleId = useId();
  const nextKey = useRef(3);
  const modalRef = useRef<HTMLDivElement>(null);
  const inputRefs = useRef(new Map<number, HTMLInputElement>());
  const [rows, setRows] = useState<CourseRowDraft[]>([
    { key: 1, title: "" },
    { key: 2, title: "" },
  ]);
  const [pendingFocusKey, setPendingFocusKey] = useState<number | null>(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (pendingFocusKey === null) return;
    inputRefs.current.get(pendingFocusKey)?.focus();
    setPendingFocusKey(null);
  }, [pendingFocusKey, rows]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!saving) {
          event.preventDefault();
          props.onClose();
        }
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = modalRef.current;
      if (!dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props, saving]);

  const existingTitles = new Set(
    props.existingCourses.map((course) => course.title.trim().toLowerCase()),
  );
  const seenInModal = new Set<string>();
  const rowStates = rows.map((row) => {
    const trimmed = row.title.trim();
    const key = trimmed.toLowerCase();
    if (trimmed === "") return { kind: "empty" as const, trimmed };
    if (existingTitles.has(key)) return { kind: "existing" as const, trimmed };
    if (seenInModal.has(key)) return { kind: "duplicate" as const, trimmed };
    seenInModal.add(key);
    return { kind: "ready" as const, trimmed };
  });

  const readyCourses = rowStates
    .filter((state) => state.kind === "ready")
    .map((state) => ({ title: state.trimmed }));
  const skippedCount = rowStates.filter(
    (state) => state.kind === "existing" || state.kind === "duplicate",
  ).length;

  function addRow(focusNew = true) {
    const key = nextKey.current;
    nextKey.current += 1;
    setRows((current) => [...current, { key, title: "" }]);
    if (focusNew) setPendingFocusKey(key);
  }

  function updateRow(key: number, title: string) {
    setError(null);
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, title } : row)),
    );
  }

  function removeRow(index: number) {
    if (rows.length <= 1) return;
    const nextFocus = rows[index + 1]?.key ?? rows[index - 1]?.key ?? null;
    setRows((current) => current.filter((_, entryIndex) => entryIndex !== index));
    if (nextFocus !== null) setPendingFocusKey(nextFocus);
  }

  function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    if (!/[\r\n]/.test(pasted)) return;
    const rawLines = pasted
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (rawLines.length === 0) return;
    event.preventDefault();
    setError(null);
    const input = event.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const prefix = input.value.slice(0, start);
    const suffix = input.value.slice(end);
    const mergedLines = rawLines.map((line, offset) => {
      let next = line;
      if (offset === 0 && prefix !== "") next = `${prefix}${next}`;
      if (offset === rawLines.length - 1 && suffix !== "") next = `${next}${suffix}`;
      return next;
    });
    let lastAddedKey: number | null = null;
    setRows((current) => {
      const before = current.slice(0, index);
      const after = current.slice(index + 1);
      const inserted = mergedLines.map((line, offset) => {
        if (offset === 0) return { key: current[index].key, title: line };
        const key = nextKey.current;
        nextKey.current += 1;
        lastAddedKey = key;
        return { key, title: line };
      });
      // Only trim trailing blank placeholder if we added rows and the last row was empty.
      const cleanedAfter =
        after.length === 1 && after[0].title.trim() === "" && inserted.length > 1 ? [] : after;
      return [...before, ...inserted, ...cleanedAfter];
    });
    if (lastAddedKey !== null) setPendingFocusKey(lastAddedKey);
  }

  function handleRowKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.metaKey || event.ctrlKey) {
      if (readyCourses.length > 0 && !saving) {
        event.preventDefault();
        void submit();
      }
      return;
    }
    event.preventDefault();
    if (index < rows.length - 1) {
      setPendingFocusKey(rows[index + 1].key);
      return;
    }
    if (rows[index].title.trim() !== "") {
      addRow(true);
      return;
    }
    if (readyCourses.length > 0 && !saving) {
      void submit();
    }
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (readyCourses.length === 0 || saving) return;
    if (!props.api.createCourses) {
      setError("Creating courses is not supported in this view.");
      return;
    }
    setSaving(true);
    setError(null);
    modalRef.current?.focus();
    const result = await props.api.createCourses(readyCourses);
    if (result.kind === "ok") {
      props.onCreated(result.value.courses);
      return;
    }
    setSaving(false);
    setError(problemText(result));
  }

  const countWord = readyCourses.length === 1 ? "course" : "courses";

  return (
    <div
      className="modal-backdrop"
      data-testid="create-courses-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) props.onClose();
      }}
    >
      <div
        ref={modalRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        tabIndex={-1}
        data-testid="create-courses-modal"
      >
        <div className="modal-head">
          <div>
            <h2 id={titleId} className="modal-title">
              Create courses
            </h2>
            <p id={subtitleId} className="modal-sub">
              Add one or more empty courses now. You can import or file documents into them anytime.
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label="Close"
            disabled={saving}
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
        <form onSubmit={(event) => void submit(event)}>
          <div className="modal-rows">
            {rows.map((row, index) => {
              const state = rowStates[index];
              const colourIndex = ((props.existingCourses.length + index) % 6) + 1;
              const hint =
                state.kind === "existing"
                  ? "Already in your courses"
                  : state.kind === "duplicate"
                    ? "Duplicate in this list"
                    : null;
              return (
                <div className="modal-row-wrap" key={row.key}>
                  <div className="modal-row">
                    <span
                      className="modal-row-dot"
                      style={{ background: `var(--course-${colourIndex})` }}
                      aria-hidden="true"
                    />
                    <input
                      ref={(node) => {
                        if (node) inputRefs.current.set(row.key, node);
                        else inputRefs.current.delete(row.key);
                      }}
                      type="text"
                      className={`input modal-input${hint ? " modal-input-warn" : ""}`}
                      value={row.title}
                      placeholder={
                        index === 0
                          ? "e.g. INFO 5940: AI-Driven Development"
                          : "e.g. CS 4780: Machine Learning"
                      }
                      aria-label={`Course ${index + 1} name`}
                      disabled={saving}
                      onChange={(event) => updateRow(row.key, event.target.value)}
                      onPaste={(event) => handlePaste(index, event)}
                      onKeyDown={(event) => handleRowKeyDown(index, event)}
                    />
                    {rows.length > 1 ? (
                      <button
                        type="button"
                        className="modal-row-remove"
                        aria-label={`Remove course ${index + 1}`}
                        disabled={saving}
                        onClick={() => removeRow(index)}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                  {hint ? <p className="modal-row-hint">{hint}</p> : null}
                </div>
              );
            })}
          </div>
          <div className="modal-actions-inline">
            <button
              type="button"
              className="link-button"
              data-testid="add-course-row"
              disabled={saving}
              onClick={() => addRow(true)}
            >
              + Add another course
            </button>
            <span className="modal-tip">Tip: paste multiple lines to add several at once</span>
          </div>
          {error ? (
            <p className="modal-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="modal-foot">
            <span className="modal-status">
              {readyCourses.length === 0
                ? "Enter at least one new course name"
                : `${readyCourses.length} ${countWord} ready${
                    skippedCount > 0 ? ` (${skippedCount} duplicate skipped)` : ""
                  }`}
            </span>
            <div className="modal-foot-buttons">
              <button
                type="button"
                className="button button-secondary"
                disabled={saving}
                onClick={props.onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button button-primary"
                data-testid="submit-create-courses"
                disabled={readyCourses.length === 0 || saving}
              >
                {saving
                  ? "Creating…"
                  : readyCourses.length === 0
                    ? "Create courses"
                    : `Create ${readyCourses.length} ${countWord}`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---- One course --------------------------------------------------------------------

const RECENT = 4;

function newestFirst(documents: readonly StoredDocument[]): StoredDocument[] {
  const saved = (document: StoredDocument) => document.lastConfirmed ?? document.firstSaved ?? "";
  return [...documents].sort((left, right) => compare(saved(right), saved(left)));
}

function CourseNotFound(props: { heading: Ref<HTMLHeadingElement>; crumbs?: boolean }) {
  return (
    <Page>
      {props.crumbs === false ? null : <Crumbs items={[{ href: coursesHref(), label: "Courses" }]} />}
      <h1 ref={props.heading} className="page-title" tabIndex={-1} data-testid="course-heading">
        Not in this course
      </h1>
    </Page>
  );
}

function CourseTitle(props: {
  heading: Ref<HTMLHeadingElement>;
  colour: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <h1 ref={props.heading} className="page-title head-title" tabIndex={-1} data-testid={props.testId}>
      <span className="course-mark" style={courseStyle(props.colour)} aria-hidden="true" />
      <span>{props.children}</span>
    </h1>
  );
}

function CoursePage(props: PageProps & { courseId: string }) {
  const { api, courseId, today } = props;
  const { load, retry } = useCourse(api, courseId, props.pollMs);
  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");
  const [query, setQuery] = useState(() => remembered.query.get(courseId) ?? "");

  if (load.state === "loading") {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (load.state === "not-found") return <CourseNotFound heading={heading} />;
  if (load.state === "error") {
    return (
      <Page>
        <Crumbs items={[{ href: coursesHref(), label: "Courses" }]} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="course-heading">
          Couldn't open this course
        </h1>
        <LoadProblem message={load.message} onRetry={retry} testId="course-load-problem" />
      </Page>
    );
  }

  const { data } = load.value;
  const crumbs = <Crumbs items={[{ href: coursesHref(), label: "Courses" }]} />;
  const title = (
    <CourseTitle heading={heading} colour={data.colour} testId="course-heading">
      {data.course.title}
    </CourseTitle>
  );

  if (data.documents.length === 0) {
    return (
      <Page>
        {crumbs}
        <div className="head">{title}</div>
        <div className="empty" data-testid="course-empty">
          <p className="empty-title">No files in this course yet</p>
          <p className="muted">
            Save the syllabus and announcements. Their deadlines and exam dates show up here.
          </p>
          <a className="button button-primary" href="#/import">
            Import files
          </a>
        </div>
      </Page>
    );
  }

  const newest = newestFirst(data.documents);
  const last = newest[0]?.lastConfirmed ?? newest[0]?.firstSaved ?? null;

  function find(event: FormEvent) {
    event.preventDefault();
    remembered.query.set(courseId, query);
    window.location.hash = filesHref(courseId);
  }

  const rail = (
    <>
      <section className="rail-part" aria-labelledby="course-recent-title">
        <h2 className="rail-title" id="course-recent-title">
          Recently saved
        </h2>
        <ul className="rail-list">
          {newest.slice(0, RECENT).map((document) => (
            <li key={document.id}>
              <a
                className="rail-row"
                href={documentHref(courseId, document.id)}
                data-testid="course-recent-link"
              >
                <span className="rail-name">{documentName(document)}</span>
                <span className="sub">
                  {fileSource(document)}, {dayLabel(document.lastConfirmed ?? document.firstSaved, todayDay())}
                </span>
              </a>
            </li>
          ))}
        </ul>
        <a className="rail-more" href={filesHref(courseId)} data-testid="course-all-files-link">
          {data.documents.length === 1 ? "All files" : `All ${plural(data.documents.length, "file", "files")}`}
        </a>
      </section>
      <section className="rail-part" aria-labelledby="course-find-title">
        <h2 className="rail-title" id="course-find-title">
          Find in this course
        </h2>
        <form className="search" role="search" aria-labelledby="course-find-title" onSubmit={find}>
          <SearchIcon />
          <label className="visually-hidden" htmlFor="course-find">
            Search names and text
          </label>
          <input
            id="course-find"
            className="input"
            type="search"
            placeholder="Search names and text"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-testid="course-find-input"
          />
        </form>
      </section>
      {data.checking > 0 ? (
        <section className="rail-part">
          <CheckingNote count={data.checking} />
        </section>
      ) : null}
      {data.missing > 0 ? (
        <section className="rail-part">
          <MissingDatesNote count={data.missing} />
        </section>
      ) : null}
    </>
  );

  return (
    <Page rail={rail}>
      {crumbs}
      <div className="head">
        {title}
        <p className="head-sub">
          <span>Dates from {plural(data.documents.length, "saved file", "saved files")}</span>
          {last ? <span>Last saved {dayLabel(last, todayDay())}</span> : null}
        </p>
      </div>
      <Callouts list={differing([data], today)} across={false} today={today} />
      <ComingUp
        viewKey={`course:${courseId}`}
        rows={agendaRows(data)}
        across={false}
        today={today}
        empty={
          data.checking > 0
            ? `Checking ${plural(data.checking, "file", "files")} for deadlines and exam dates.`
            : "No deadlines or exam dates in your saved files yet. Saving the syllabus usually helps."
        }
      />
    </Page>
  );
}

// ---- Check page (screen rule 18) -----------------------------------------------------

function CheckPage(props: PageProps & { courseId: string; item: string }) {
  const { api, courseId, today } = props;
  const { load, retry } = useCourse(api, courseId, props.pollMs);
  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");

  if (load.state === "loading") {
    return (
      <Page wide>
        <Loading />
      </Page>
    );
  }
  if (load.state === "not-found") return <CourseNotFound heading={heading} />;
  if (load.state === "error") {
    return (
      <Page wide>
        <Crumbs items={[{ href: coursesHref(), label: "Courses" }]} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="check-heading">
          Couldn't check this item
        </h1>
        <LoadProblem message={load.message} onRetry={retry} testId="check-load-problem" />
      </Page>
    );
  }

  const { data } = load.value;
  const crumbs = (
    <Crumbs
      items={[
        { href: coursesHref(), label: "Courses" },
        { href: courseHref(courseId), label: data.course.title },
      ]}
    />
  );
  const item = data.items.find((entry) => entry.key === props.item);
  if (!item) {
    return (
      <Page wide>
        {crumbs}
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="check-heading">
          Not in this course
        </h1>
      </Page>
    );
  }

  const byId = new Map(data.documents.map((document) => [document.id, document]));
  const firstDay = nextDate(item, today) ?? item.dates[0].value;
  const place = item.places.length === 1 ? item.places[0].value : null;
  const fileCount = (claims: readonly Fact[]) => claimDocuments(claims).length;

  let verdict: ReactNode;
  let sub: string;
  if (differs(item)) {
    verdict = (
      <>
        <StatusIcon tone="problem" />
        <span>Your files give {item.dates.length} different dates</span>
      </>
    );
    sub = "The library doesn't pick one. Ask your instructor which date applies.";
  } else {
    const count = fileCount(item.dates[0].claims);
    verdict = (
      <>
        <StatusIcon tone="done" />
        <span>
          {item.exam ? "" : "Due "}
          {longDay(item.dates[0].value, today)}
          {place ? `, ${place}` : ""}
        </span>
      </>
    );
    sub =
      count > 1
        ? `${plural(count, "saved file", "saved files")} give this date, and none gives another.`
        : "One saved file gives this date. No other saved file mentions it.";
  }

  return (
    <Page wide>
      {crumbs}
      <div className="head head-tight">
        <CourseTitle heading={heading} colour={data.colour} testId="check-heading">
          {itemName(item.key)}
        </CourseTitle>
        <p className="head-sub">
          <span>{courseShortName(data.course.title)}</span>
          <span>{item.exam ? "Exam" : "Deadline"}</span>
          {isDay(firstDay) ? <span>{howFar(firstDay, today)}</span> : null}
        </p>
      </div>
      <p className="verdict" data-testid="check-verdict-text">
        {verdict}
      </p>
      <p className="verdict-sub">{sub}</p>
      {item.places.length > 1 ? (
        <p className="verdict-sub places-differ" data-testid="check-places-text">
          Your files name {item.places.length} places: {item.places.map((group) => group.value).join(" or ")}.
        </p>
      ) : null}
      <div
        className="versus"
        style={{ "--n": Math.min(item.dates.length, 3) } as CSSProperties}
        data-testid="check-dates-region"
      >
        {item.dates.map((group) => {
          const files = claimDocuments(group.claims);
          return (
            <section
              className="side"
              key={group.value}
              aria-label={longDay(group.value, today)}
              data-testid="check-date-column"
            >
              <h2 className="side-date">{longDay(group.value, today)}</h2>
              <p className="side-count">
                {files.length === 1 ? "1 file says this" : `${files.length} files say this`}
              </p>
              {files.map((entry) => (
                <ClaimEntry
                  key={entry.documentId}
                  courseId={courseId}
                  item={item.key}
                  document={byId.get(entry.documentId) ?? null}
                  documentId={entry.documentId}
                  claims={entry.claims}
                />
              ))}
            </section>
          );
        })}
      </div>
    </Page>
  );
}

function ClaimEntry(props: {
  courseId: string;
  item: string;
  document: StoredDocument | null;
  documentId: string;
  claims: readonly Fact[];
}) {
  const { document } = props;
  const web = document ? webPlace(document.places) : null;
  const site = web ? siteName(web) : null;
  const quotes = [...new Set(props.claims.map((claim) => quoteExcerpt(claim.quote, props.item)))];
  const savedOn = props.claims[0]?.capturedAt ?? document?.firstSaved ?? null;
  return (
    <article className="entry" data-testid="check-file-entry">
      <p className="entry-name">{document ? documentName(document) : "A saved file"}</p>
      <p className="entry-where">
        {document ? fileSource(document) : "Saved file"}, saved {dayLabel(savedOn, todayDay())}
      </p>
      {quotes.map((quote) => (
        <blockquote key={quote}>{quote}</blockquote>
      ))}
      <div className="actions">
        <a href={documentHref(props.courseId, props.documentId, props.item)} data-testid="check-open-copy-link">
          Open your saved copy
        </a>
        {web && site ? (
          <a href={web.label} target="_blank" rel="noreferrer noopener" data-testid="check-open-site-link">
            Open on {site}
          </a>
        ) : null}
      </div>
    </article>
  );
}

// ---- Files page (screen rule 22) -------------------------------------------------------

const FILE_PAGE = 50;

// The library searches read text only, so a file with no successful read is
// searched by its name alone.
function hasReadText(document: StoredDocument): boolean {
  return document.jobs.some((job) => job.kind === "text-read" && job.status === "succeeded");
}

type TextSearch =
  | { state: "idle" }
  | { state: "searching"; words: string }
  | { state: "done"; words: string; matches: Map<string, string> }
  // Screen rule 11: the text search cannot be read right now. Names are
  // still searched, and the full list is one click away.
  | { state: "unavailable"; words: string }
  | { state: "error"; words: string; message: string };

// How long typing pauses before the text search is sent.
const SEARCH_PAUSE_MS = 200;

function FilesPage(props: PageProps & { courseId: string }) {
  const { api, courseId } = props;
  const { load, retry } = useCourse(api, courseId, props.pollMs);
  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");
  const [query, setQuery] = useState(() => remembered.query.get(courseId) ?? "");
  const [shown, setShown] = useState(FILE_PAGE);
  const [textSearch, setTextSearch] = useState<TextSearch>({ state: "idle" });
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // "Removed “name”." when a file page removed its file and opened this page.
  const [removed, setRemoved] = useState<string | null>(null);
  useEffect(() => {
    const note = takeNote();
    if (note) setRemoved(note);
  }, []);

  const words = searchWords(query);
  const wordKey = words.join(" ");

  useEffect(() => {
    remembered.query.set(courseId, query);
  }, [courseId, query]);

  useEffect(() => {
    if (wordKey === "") {
      setTextSearch({ state: "idle" });
      return;
    }
    let live = true;
    setTextSearch({ state: "searching", words: wordKey });
    const timer = setTimeout(() => {
      void api.searchText(courseId, wordKey).then((result) => {
        if (!live) return;
        if (result.kind === "ok" && result.value.status === "index_unavailable") {
          setTextSearch({ state: "unavailable", words: wordKey });
        } else if (result.kind === "ok") {
          setTextSearch({ state: "done", words: wordKey, matches: matchMap(result.value.items) });
        } else {
          setTextSearch({
            state: "error",
            words: wordKey,
            message: result.kind === "error" ? result.message : "The library could not search this course.",
          });
        }
      });
    }, SEARCH_PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, courseId, wordKey, attempt]);

  if (load.state === "loading") {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (load.state === "not-found") return <CourseNotFound heading={heading} />;
  if (load.state === "error") {
    return (
      <Page>
        <Crumbs items={[{ href: coursesHref(), label: "Courses" }]} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="files-heading">
          Couldn't open this course
        </h1>
        <LoadProblem message={load.message} onRetry={retry} testId="files-load-problem" />
      </Page>
    );
  }

  const { data } = load.value;
  const all = newestFirst(data.documents);
  const typed = query.trim() !== "";
  const textMatches = textSearch.state === "done" ? textSearch.matches : new Map<string, string>();

  // Every searched word in the name, or the library found them all in the text.
  const hits = typed
    ? all.filter((document) => {
        const name = searchableName(documentName(document));
        return (
          words.length > 0 &&
          (words.every((word) => name.includes(word)) || (hasReadText(document) && textMatches.has(document.id)))
        );
      })
    : all;
  const rows = hits.slice(0, shown);
  const unread = typed ? all.filter((document) => !hasReadText(document)).length : 0;

  let status: ReactNode = null;
  if (typed && words.length === 0) {
    status = (
      <p className="quiet" role="status" data-testid="files-search-words-text">
        Type a word with letters or numbers to search.
      </p>
    );
  } else if (typed && textSearch.state === "unavailable") {
    status = (
      <p className="quiet" role="status" data-testid="files-search-unavailable-text">
        Text search isn't available right now, so only file names were searched.{" "}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setQuery("");
            input.current?.focus();
          }}
          data-testid="files-show-all-button"
        >
          Show all files
        </button>
      </p>
    );
  } else if (typed && textSearch.state === "error") {
    status = (
      <LoadProblem
        message={`Only file names were searched. ${textSearch.message}`}
        onRetry={() => setAttempt((count) => count + 1)}
        testId="files-search-problem"
      />
    );
  }

  const searchDone =
    textSearch.state === "done" || textSearch.state === "unavailable" || textSearch.state === "error";

  return (
    <Page>
      <Crumbs
        items={[
          { href: coursesHref(), label: "Courses" },
          { href: courseHref(courseId), label: data.course.title },
        ]}
      />
      <div className="head">
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="files-heading">
          Files
        </h1>
        <p className="head-sub">
          <span>
            {plural(all.length, "file", "files")} saved for {courseShortName(data.course.title)}, newest first
          </span>
        </p>
      </div>
      {removed ? (
        <p className="removed-note" role="status" data-testid="files-removed-text">
          {removed}
        </p>
      ) : null}
      <form className="search files-search" role="search" onSubmit={(event) => event.preventDefault()}>
        <SearchIcon />
        <label className="visually-hidden" htmlFor="files-search">
          Search names and text
        </label>
        <input
          ref={input}
          id="files-search"
          className="input"
          type="search"
          placeholder="Search names and text"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setShown(FILE_PAGE);
          }}
          data-testid="files-search-input"
        />
      </form>
      {status}
      {typed && words.length > 0 && unread > 0 ? (
        <p className="search-note" data-testid="files-search-note-text">
          {plural(unread, "file has", "files have")} no read text, so only{" "}
          {unread === 1 ? "its name was" : "their names were"} searched.
        </p>
      ) : null}
      {all.length === 0 ? (
        <p className="quiet">No files in this course yet.</p>
      ) : typed && words.length > 0 && hits.length === 0 && searchDone ? (
        <p className="quiet" role="status" data-testid="files-nothing-text">
          Nothing matches “{query.trim()}”. Check the spelling, or search for fewer words.{" "}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setQuery("");
              input.current?.focus();
            }}
            data-testid="files-clear-search-button"
          >
            Clear search
          </button>
        </p>
      ) : (
        <>
          <ul className="files" id="files-list">
            {rows.map((document) => (
              <FileRow
                key={document.id}
                courseId={courseId}
                document={document}
                words={words}
                textMatch={typed ? (textMatches.get(document.id) ?? null) : null}
              />
            ))}
          </ul>
          {hits.length > FILE_PAGE ? (
            <p className="foot">
              {shown < hits.length ? (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setShown((count) => count + FILE_PAGE)}
                  data-testid="files-show-more-button"
                >
                  Show {Math.min(FILE_PAGE, hits.length - shown).toLocaleString("en-US")} more
                </button>
              ) : null}
              {shown > FILE_PAGE ? (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setShown(FILE_PAGE)}
                  data-testid="files-show-fewer-button"
                >
                  Show fewer
                </button>
              ) : null}
            </p>
          ) : null}
        </>
      )}
    </Page>
  );
}

// The best-ranked passage of each matching file. Hits come best first.
function matchMap(hits: readonly SearchHit[]): Map<string, string> {
  const matches = new Map<string, string>();
  for (const hit of hits) {
    if (!matches.has(hit.ref.documentId)) matches.set(hit.ref.documentId, hit.preview);
  }
  return matches;
}

function FileRow(props: {
  courseId: string;
  document: StoredDocument;
  words: readonly string[];
  textMatch: string | null;
}) {
  const { document } = props;
  const read = document.jobs.find((job) => job.kind === "text-read");
  const view = read ? jobView(read) : null;
  const parts = props.textMatch ? snippet(props.textMatch, props.words) : null;
  return (
    <li>
      <a
        className="file-row"
        href={documentHref(props.courseId, document.id)}
        title={documentName(document)}
        data-testid="files-row-link"
      >
        <span className="file-text">
          <span className="file-name">{documentName(document)}</span>
          <span className="sub">
            <span>{fileSource(document)}</span>
            {view && view.tone !== "done" ? (
              <span className="with-icon">
                <StatusIcon tone={view.tone} />
                {view.label}
              </span>
            ) : null}
          </span>
          {parts ? (
            <span className="snippet" data-testid="files-snippet-text">
              {parts.map((part, index) =>
                part.match ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>,
              )}
            </span>
          ) : null}
        </span>
        <span className="side">Saved {dayLabel(document.lastConfirmed ?? document.firstSaved, todayDay())}</span>
        <ChevronRight />
      </a>
    </li>
  );
}
