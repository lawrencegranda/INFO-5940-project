// Courses screen (plan Step 7): the course list, one course's files, and word
// search inside one course. One document opens in `CourseDocument`
// (Document.tsx). Screen rules 2, 3, and 5.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Course, LibraryApi, SearchMatch, StoredDocument } from "../api.ts";
import {
  documentName,
  inboxGroup,
  jobView,
  savedDates,
  searchWords,
  snippet,
  type SnippetPart,
} from "../view.ts";
import {
  CourseDocument,
  courseHref,
  coursesHref,
  Crumbs,
  documentHref,
  LoadProblem,
  POLL_MS,
  StatusIcon,
  useHeadingFocus,
  type Load,
} from "./Document.tsx";

export type CoursesApi = Pick<
  LibraryApi,
  | "listCourses"
  | "listCourseDocuments"
  | "search"
  | "readDocument"
  | "readHistory"
  | "readOriginal"
  | "retryJob"
>;

export type CourseRoute =
  | { kind: "list" }
  | { kind: "course"; courseId: string }
  | { kind: "document"; courseId: string; documentId: string };

// `#/courses`, `#/courses/<course>`, `#/courses/<course>/documents/<document>`.
// Ids are percent-encoded. Anything else is the course list.
export function courseRoute(hash: string): CourseRoute {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/").map(decodePart);
  if (parts[0] !== "courses" || !parts[1]) return { kind: "list" };
  if (parts[2] === "documents" && parts[3]) {
    return { kind: "document", courseId: parts[1], documentId: parts[3] };
  }
  return { kind: "course", courseId: parts[1] };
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
}) {
  const { route } = props;
  if (route.kind === "document") {
    return (
      <CourseDocument
        key={`${route.courseId}/${route.documentId}`}
        api={props.api}
        courseId={route.courseId}
        documentId={route.documentId}
        focusHeading={props.focusHeading}
        pollMs={props.pollMs}
      />
    );
  }
  if (route.kind === "course") {
    return (
      <CoursePage
        key={route.courseId}
        api={props.api}
        courseId={route.courseId}
        focusHeading={props.focusHeading}
        pollMs={props.pollMs}
      />
    );
  }
  return <CourseList api={props.api} focusHeading={props.focusHeading} />;
}

const count = (value: number) => value.toLocaleString("en-US");

// ---- Course list ------------------------------------------------------------

function CourseList(props: { api: CoursesApi; focusHeading: boolean }) {
  const { api } = props;
  const [load, setLoad] = useState<Load<Course[]>>({ state: "loading" });

  const reload = useCallback(async () => {
    const result = await api.listCourses();
    setLoad(
      result.kind === "ok"
        ? { state: "ready", value: result.value }
        : {
            state: "error",
            message:
              result.kind === "error" ? result.message : "The library could not list courses.",
          },
    );
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");

  return (
    <>
      <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="courses-heading">
        Courses
      </h1>
      {load.state === "loading" ? (
        <p className="muted" aria-busy="true">
          Loading courses…
        </p>
      ) : load.state === "error" || load.state === "not-found" ? (
        <LoadProblem
          message={load.state === "error" ? load.message : "The library could not list courses."}
          onRetry={() => {
            setLoad({ state: "loading" });
            void reload();
          }}
          testId="courses-load-problem"
        />
      ) : load.value.length === 0 ? (
        <div className="empty" data-testid="courses-empty-region">
          <p className="empty-title">No courses yet</p>
          <p className="muted">Add a file to a course from the Inbox, and the course shows here.</p>
          <a className="button button-primary" href="#/inbox">
            Go to the Inbox
          </a>
        </div>
      ) : (
        <>
          <p className="lede">Choose a course to see its files.</p>
          <ul className="result-list links">
            {load.value.map((course) => (
              <li key={course.id}>
                <a className="link-row" href={courseHref(course.id)} data-testid="course-link">
                  <span className="link-text">
                    <span className="link-name">{course.title}</span>
                  </span>
                  <Chevron />
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

// ---- One course ------------------------------------------------------------

type Filter = "all" | "attention" | "reading";

const FILTERS: ReadonlyArray<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "attention", label: "Couldn't read" },
  { id: "reading", label: "Still reading" },
];

// A course with more files than this starts with its folders closed.
const OPEN_LIMIT = 50;
// Files shown in a folder before "Show all".
const FOLDER_PREVIEW = 10;
// Rows per page in a plain list or in search matches.
const PAGE = 50;
const SEARCH_DELAY_MS = 250;

// What the student left on a course page, kept for this page visit so coming
// back from a file does not lose the search.
type CourseView = {
  filter: Filter;
  query: string;
  open: Record<string, boolean>;
  showAll: Record<string, boolean>;
};
const remembered = new Map<string, CourseView>();

// For tests: start every course page fresh.
export function forgetCourseViews(): void {
  remembered.clear();
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

type CourseData = { course: Course | null; documents: StoredDocument[] };

type TextSearch =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; matches: Map<string, string> };

function CoursePage(props: {
  api: CoursesApi;
  courseId: string;
  focusHeading: boolean;
  pollMs?: number;
}) {
  const { api, courseId } = props;
  const pollMs = props.pollMs ?? POLL_MS;
  const saved = remembered.get(courseId);
  const [load, setLoad] = useState<Load<CourseData>>({ state: "loading" });
  const [filter, setFilter] = useState<Filter>(saved?.filter ?? "all");
  const [query, setQuery] = useState(saved?.query ?? "");
  const [searched, setSearched] = useState(saved?.query ?? "");
  const [open, setOpen] = useState<Record<string, boolean>>(saved?.open ?? {});
  const [showAll, setShowAll] = useState<Record<string, boolean>>(saved?.showAll ?? {});
  const [pages, setPages] = useState(1);
  const [textSearch, setTextSearch] = useState<TextSearch>({ state: "idle" });
  const [searchAttempt, setSearchAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    remembered.set(courseId, { filter, query: searched, open, showAll });
  }, [courseId, filter, searched, open, showAll]);

  const reload = useCallback(async () => {
    const [courses, documents] = await Promise.all([
      api.listCourses(),
      api.listCourseDocuments(courseId),
    ]);
    if (!alive.current) return;
    const course =
      courses.kind === "ok" ? (courses.value.find((entry) => entry.id === courseId) ?? null) : null;
    if (documents.kind === "not-found") {
      setLoad({ state: "not-found" });
    } else if (documents.kind !== "ok") {
      setLoad({
        state: "error",
        message:
          documents.kind === "error" ? documents.message : "The library could not list this course.",
      });
    } else {
      setLoad({ state: "ready", value: { course, documents: documents.value } });
    }
  }, [api, courseId]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const documents = load.state === "ready" ? load.value.documents : [];
  const waiting = documents.some((document) =>
    document.jobs.some((job) => job.status === "pending"),
  );
  useEffect(() => {
    if (!waiting || pollMs <= 0) return;
    const timer = setTimeout(() => void reload(), pollMs);
    return () => clearTimeout(timer);
  }, [waiting, load, reload, pollMs]);

  // Searches a short moment after typing stops, or at once on Enter.
  useEffect(() => {
    if (query === searched) return;
    const timer = setTimeout(() => {
      setSearched(query);
      setPages(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, searched]);

  const words = useMemo(() => searchWords(searched), [searched]);
  const wordKey = words.join(" ");

  useEffect(() => {
    if (wordKey === "") {
      setTextSearch({ state: "idle" });
      return;
    }
    let live = true;
    setTextSearch({ state: "loading" });
    void api.search(courseId, wordKey).then((result) => {
      if (!live) return;
      if (result.kind === "ok") {
        setTextSearch({ state: "ready", matches: matchMap(result.value) });
      } else {
        setTextSearch({
          state: "error",
          message:
            result.kind === "error" ? result.message : "The library could not search this course.",
        });
      }
    });
    return () => {
      live = false;
    };
  }, [api, courseId, wordKey, searchAttempt]);

  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");
  const crumbs = [{ href: coursesHref(), label: "Courses" }];

  if (load.state === "loading") {
    return (
      <>
        <Crumbs items={crumbs} />
        <p className="muted" aria-busy="true">
          Loading the course…
        </p>
      </>
    );
  }

  if (load.state === "not-found") {
    return (
      <>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="course-heading">
          Course not found
        </h1>
        <p className="page-sub">There is no course with this name in your library.</p>
      </>
    );
  }

  if (load.state === "error") {
    return (
      <>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="course-heading">
          Couldn't open this course
        </h1>
        <p className="page-sub">The library did not send its files.</p>
        <LoadProblem
          message={load.message}
          onRetry={() => {
            setLoad({ state: "loading" });
            void reload();
          }}
          testId="course-load-problem"
        />
      </>
    );
  }

  const title = load.value.course?.title ?? courseId;

  if (documents.length === 0) {
    return (
      <>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="course-heading">
          {title}
        </h1>
        <div className="empty" data-testid="course-empty-region">
          <p className="empty-title">No files in this course yet</p>
          <p className="muted">Add files from the Inbox, or import them straight into this course.</p>
          <a className="button button-primary" href="#/import">
            Import files
          </a>
        </div>
      </>
    );
  }

  const counts: Record<Filter, number> = { all: documents.length, attention: 0, reading: 0 };
  for (const document of documents) {
    const group = inboxGroup(document.jobs);
    if (group !== "ready") counts[group] += 1;
  }
  // A filter with nothing left in it (after a retry) falls back to All.
  const active: Filter = counts[filter] > 0 ? filter : "all";
  const tabs = FILTERS.filter((item) => item.id === "all" || counts[item.id] > 0);
  const shown = documents.filter(
    (document) => active === "all" || inboxGroup(document.jobs) === active,
  );

  function clearSearch() {
    setQuery("");
    setSearched("");
    setPages(1);
    input.current?.focus();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSearched(query);
    setPages(1);
  }

  const typed = searched.trim() !== "";
  let status = "";
  let body: ReactNode;

  if (typed && words.length === 0) {
    status = "Nothing to search for.";
    body = (
      <p className="nothing" data-testid="course-search-words-text">
        Search finds English letters and numbers only for now. Try a word like “midterm”.
        <ClearSearch onClick={clearSearch} />
      </p>
    );
  } else if (typed && textSearch.state === "error") {
    body = (
      <LoadProblem
        message={textSearch.message}
        onRetry={() => setSearchAttempt((value) => value + 1)}
        testId="course-search-problem"
      />
    );
  } else if (typed && textSearch.state !== "ready") {
    body = (
      <p className="muted" aria-busy="true">
        Searching…
      </p>
    );
  } else if (typed && textSearch.state === "ready") {
    const hits = searchHits(shown, words, textSearch.matches);
    const unread = shown.filter((document) => !hasReadText(document)).length;
    const note =
      unread > 0 ? (
        <p className="search-note" data-testid="course-search-note-text">
          {count(unread)} {unread === 1 ? "file has" : "files have"} no readable text yet, so only{" "}
          {unread === 1 ? "its name was" : "their names were"} searched.
        </p>
      ) : null;
    if (hits.length === 0) {
      status = `Nothing matches ${searched.trim()}.`;
      body = (
        <>
          {note}
          <p className="nothing" data-testid="course-no-match-text">
            Nothing matches “{searched.trim()}”. Check the spelling, or search for fewer words.
            <ClearSearch onClick={clearSearch} />
          </p>
        </>
      );
    } else {
      const page = hits.slice(0, PAGE * pages);
      status = `${count(hits.length)} ${hits.length === 1 ? "match" : "matches"}.`;
      body = (
        <>
          {note}
          <div className="result-group-head">
            <p className="toggle-title toggle-title-sm" data-testid="course-match-count-text">
              {count(hits.length)} {hits.length === 1 ? "match" : "matches"}
            </p>
            <ClearSearch onClick={clearSearch} />
          </div>
          <ul className="result-list links">
            {page.map((hit) => (
              <DocumentRow
                key={hit.document.id}
                courseId={courseId}
                document={hit.document}
                snippet={hit.snippet}
              />
            ))}
          </ul>
          {hits.length > page.length ? (
            <p>
              <button
                type="button"
                className="link-button"
                onClick={() => setPages((value) => value + 1)}
                data-testid="course-show-more-button"
              >
                Show {count(Math.min(PAGE, hits.length - page.length))} more
              </button>
            </p>
          ) : null}
        </>
      );
    }
  } else {
    body = (
      <FolderList
        courseId={courseId}
        documents={shown}
        startOpen={documents.length <= OPEN_LIMIT}
        open={open}
        showAll={showAll}
        pages={pages}
        onToggle={(folder, value) => setOpen((all) => ({ ...all, [folder]: value }))}
        onShowAll={(folder) => setShowAll((all) => ({ ...all, [folder]: true }))}
        onMore={() => setPages((value) => value + 1)}
      />
    );
  }

  return (
    <>
      <Crumbs items={crumbs} />
      <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="course-heading">
        {title}
      </h1>
      <p className="page-sub" data-testid="course-file-count-text">
        {count(documents.length)} {documents.length === 1 ? "file" : "files"}
      </p>
      <div className="toolbar">
        {tabs.length > 1 ? (
          <div className="filters" role="group" aria-label="Show">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                className="filter"
                aria-pressed={active === item.id}
                onClick={() => {
                  setFilter(item.id);
                  setPages(1);
                }}
                data-testid={`course-filter-${item.id}-button`}
              >
                {item.label} <span className="count">{count(counts[item.id])}</span>
              </button>
            ))}
          </div>
        ) : null}
        <form className="search course-search" role="search" onSubmit={submit}>
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.75" />
            <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
          <label className="visually-hidden" htmlFor="course-search">
            Search names and text in this course
          </label>
          <input
            ref={input}
            id="course-search"
            className="input"
            type="search"
            placeholder="Search names and text"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-testid="course-search-input"
          />
        </form>
      </div>
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {body}
    </>
  );
}

function matchMap(matches: readonly SearchMatch[]): Map<string, string> {
  return new Map(matches.map((match) => [match.documentId, match.text]));
}

// The library searches read text only, so a file with no successful read is
// searched by its name alone.
function hasReadText(document: StoredDocument): boolean {
  return document.jobs.some((job) => job.kind === "text-read" && job.status === "succeeded");
}

type Hit = { document: StoredDocument; snippet: SnippetPart[] | null; inName: boolean };

// Every searched word in the name, or the library found them all in the text.
// Name matches first, then by name.
function searchHits(
  documents: readonly StoredDocument[],
  words: readonly string[],
  matches: Map<string, string>,
): Hit[] {
  const hits: Hit[] = [];
  for (const document of documents) {
    const name = documentName(document).toLowerCase();
    const inName = words.every((word) => name.includes(word));
    const text = matches.get(document.id);
    if (!inName && text === undefined) continue;
    hits.push({ document, inName, snippet: text === undefined ? null : snippet(text, words) });
  }
  return hits.sort(
    (a, b) =>
      Number(b.inName) - Number(a.inName) ||
      collator.compare(documentName(a.document), documentName(b.document)),
  );
}

function FolderList(props: {
  courseId: string;
  documents: readonly StoredDocument[];
  startOpen: boolean;
  open: Record<string, boolean>;
  showAll: Record<string, boolean>;
  pages: number;
  onToggle: (folder: string, open: boolean) => void;
  onShowAll: (folder: string) => void;
  onMore: () => void;
}) {
  const sorted = [...props.documents].sort((a, b) =>
    collator.compare(documentName(a), documentName(b)),
  );
  const byFolder = new Map<string, StoredDocument[]>();
  for (const document of sorted) {
    const folder = document.folder.trim();
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), document]);
  }
  // Named folders in order, files with no folder last.
  const folders = [...byFolder.keys()].sort(
    (a, b) => Number(a === "") - Number(b === "") || collator.compare(a, b),
  );

  // A course that uses no folders is one list.
  if (folders.length === 1 && folders[0] === "") {
    const page = sorted.slice(0, PAGE * props.pages);
    return (
      <>
        <ul className="result-list links">
          {page.map((document) => (
            <DocumentRow key={document.id} courseId={props.courseId} document={document} />
          ))}
        </ul>
        {sorted.length > page.length ? (
          <p>
            <button
              type="button"
              className="link-button"
              onClick={props.onMore}
              data-testid="course-show-more-button"
            >
              Show {count(Math.min(PAGE, sorted.length - page.length))} more
            </button>
          </p>
        ) : null}
      </>
    );
  }

  return (
    <>
      {folders.map((folder, index) => {
        const items = byFolder.get(folder) ?? [];
        const isOpen = props.open[folder] ?? props.startOpen;
        const rows = props.showAll[folder] ? items : items.slice(0, FOLDER_PREVIEW);
        const label = folder === "" ? "No folder" : folder;
        const listId = `course-folder-${index}`;
        return (
          <section key={folder} className="result-group" aria-label={label}>
            <div className="result-group-head">
              <button
                type="button"
                className="toggle"
                aria-expanded={isOpen}
                aria-controls={listId}
                onClick={() => props.onToggle(folder, !isOpen)}
                data-testid="course-folder-toggle"
              >
                <Chevron />
                <span className="toggle-title toggle-title-sm">
                  {label} <span className="count">{count(items.length)}</span>
                </span>
              </button>
            </div>
            {isOpen ? (
              <ul className="result-list links" id={listId}>
                {rows.map((document) => (
                  <DocumentRow key={document.id} courseId={props.courseId} document={document} />
                ))}
                {items.length > rows.length ? (
                  <li className="result-more">
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => props.onShowAll(folder)}
                      data-testid="course-folder-show-all-button"
                    >
                      Show all {count(items.length)}
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

function DocumentRow(props: {
  courseId: string;
  document: StoredDocument;
  snippet?: SnippetPart[] | null;
}) {
  const { document } = props;
  const name = documentName(document);
  // A problem shows before a wait. A finished file shows no status.
  const job =
    document.jobs.find((entry) => jobView(entry).tone === "problem") ??
    document.jobs.find((entry) => jobView(entry).tone === "waiting");
  const view = job ? jobView(job) : null;
  return (
    <li>
      <a
        className="link-row"
        href={documentHref(props.courseId, document.id)}
        title={name}
        data-testid="course-document-link"
      >
        <span className="link-text">
          <span className="link-name">{name}</span>
          {props.snippet ? (
            <span className="snippet" data-testid="course-snippet-text">
              {props.snippet.map((part, index) =>
                part.match ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>,
              )}
            </span>
          ) : (
            <span className="link-meta">
              {view ? (
                <span className="with-icon" data-testid="course-document-status-text">
                  <StatusIcon tone={view.tone} />
                  {job?.kind !== "text-read" ? `${view.kindLabel} ` : ""}
                  {view.label}
                </span>
              ) : null}
              <span>
                {savedDates(document)[0].label} {savedDates(document)[0].value}
              </span>
            </span>
          )}
        </span>
        <Chevron />
      </a>
    </li>
  );
}

function ClearSearch(props: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="link-button"
      onClick={props.onClick}
      data-testid="course-clear-search-button"
    >
      Clear search
    </button>
  );
}

function Chevron() {
  return (
    <svg className="chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M4 6l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
