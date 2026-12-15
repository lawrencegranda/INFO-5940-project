// Inbox screen (plan Step 5). Files saved without a course: a list sorted by
// what each file needs, and the selected file's details, where the student
// picks its course. Screen rules 1, 2, 3, 4, and 10; US-02, US-09, US-12,
// US-23.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { Course, FilingResult, LibraryApi, StoredDocument } from "../api.ts";
import {
  todayDay,
  dayLabel,
  documentName as nameOf,
  INBOX_GROUPS,
  inboxGroup,
  jobView,
  newCourseId,
  savedDates,
  type InboxGroup,
} from "../view.ts";
import { JobList, StatusIcon } from "./Document.tsx";
import { RemoveDocument, removedNote } from "./Remove.tsx";

export type InboxApi = Pick<
  LibraryApi,
  | "listInbox"
  | "listCourses"
  | "retryJob"
  | "filingSuggestion"
  | "editMetadata"
  | "removeDocument"
>;

type Load =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; documents: StoredDocument[]; courses: Course[] };

// What the model said about one file, kept while the student moves around the
// inbox so a file is asked about once per version.
export type SuggestionState =
  | { state: "asking" }
  | { state: "answered"; result: FilingResult }
  | { state: "problem"; message: string };

// While any job is still waiting, the inbox reloads on this interval so a
// finished read shows without a page reload.
const POLL_MS = 2000;
// While the Inbox is open and idle, look for files the extension just saved.

const NEW_COURSE = "__new__";

// The title the student gave the file, else its file name or address
// (issue 14), else "Untitled file". The rule lives in view.ts so the course
// pages use the same names.
export function documentName(document: StoredDocument): string {
  return nameOf(document);
}

function suggestionKey(document: StoredDocument): string {
  return `${document.id}:${document.currentVersionId ?? ""}`;
}

// The one short line under a file's name in the list.
function rowSummary(document: StoredDocument, group: InboxGroup): string {
  if (group === "attention") {
    const problem = document.jobs.find(
      (job) => job.status === "failed" || job.status === "unsupported",
    );
    return problem ? jobView(problem).label : "Couldn't read";
  }
  if (group === "reading") return "Reading…";
  return `Saved ${dayLabel(document.firstSaved, todayDay())}`;
}

function groupDocuments(documents: StoredDocument[]) {
  return INBOX_GROUPS.map((group) => ({
    ...group,
    documents: documents.filter((document) => inboxGroup(document.jobs) === group.id),
  })).filter((group) => group.documents.length > 0);
}

export function Inbox(props: { api: InboxApi; pollMs?: number; onCoursesChanged?: (courses: Course[]) => void }) {
  const { api, onCoursesChanged } = props;
  const pollMs = props.pollMs ?? POLL_MS;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // "Removed “name”." after a removal, shown above the list (follow-up Step 2).
  const [removed, setRemoved] = useState<string | null>(null);
  const removedLine = useRef<HTMLParagraphElement>(null);
  const [suggestions, setSuggestions] = useState<Record<string, SuggestionState>>({});
  const asked = useRef(new Set<string>());
  const alive = useRef(true);
  const detail = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const reloadId = useRef(0);
  const lastSnapshot = useRef("");
  const screenState = useRef(load.state);
  screenState.current = load.state;
  const reload = useCallback(async () => {
    const id = ++reloadId.current;
    const [inbox, courses] = await Promise.all([api.listInbox(), api.listCourses()]);
    if (!alive.current || id !== reloadId.current) return;
    if (inbox.kind === "ok") {
      const snapshot = JSON.stringify({
        documents: inbox.value.map((document) => ({
          id: document.id,
          revision: document.revision,
          title: document.documentTitle,
          jobs: document.jobs.map((job) => ({
            kind: job.kind,
            status: job.status,
            message: job.message,
          })),
        })),
        courses:
          courses.kind === "ok"
            ? courses.value.map((course) => ({ id: course.id, title: course.title }))
            : [],
      });
      // An unchanged list does not redraw a screen that is already showing it.
      // A reload that started from loading or an error still has to leave that state.
      if (snapshot === lastSnapshot.current && screenState.current === "ready") return;
      lastSnapshot.current = snapshot;
      if (courses.kind === "ok") onCoursesChanged?.(courses.value);
      setLoad({
        state: "ready",
        documents: inbox.value,
        // Without the course list the student can still name a new course.
        courses: courses.kind === "ok" ? courses.value : [],
      });
    } else {
      setLoad({
        state: "error",
        message:
          inbox.kind === "error" ? inbox.message : "The library could not list the inbox.",
      });
    }
  }, [api, onCoursesChanged]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const documents = load.state === "ready" ? load.documents : [];
  const courses = load.state === "ready" ? load.courses : [];
  const waiting = documents.some((document) =>
    document.jobs.some((job) => job.status === "pending"),
  );

  useEffect(() => {
    if (!waiting || pollMs <= 0) return;
    const timer = setInterval(() => void reload(), pollMs);
    return () => clearInterval(timer);
  }, [waiting, reload, pollMs]);

  // A save from the extension is not in this list yet, so the pending-job
  // poll above never starts. Refresh while the Inbox stays open.
  useEffect(() => {
    if (waiting || load.state !== "ready" || pollMs <= 0) return;
    const timer = setInterval(() => void reload(), pollMs);
    return () => clearInterval(timer);
  }, [waiting, load.state, reload, pollMs]);

  const groups = groupDocuments(documents);
  const ordered = groups.flatMap((group) => group.documents);
  // Keep the selection across reloads. If the selected file left the inbox
  // (it was added to a course), select the file that took its place.
  const lastIndex = useRef(0);
  const found = ordered.findIndex((document) => document.id === selectedId);
  const selected =
    found >= 0 ? ordered[found] : ordered[Math.min(lastIndex.current, ordered.length - 1)];
  if (found >= 0) lastIndex.current = found;

  // Ask the model about the selected file only, once per version. It runs on
  // this computer and takes a few seconds, so it is not run for every row.
  useEffect(() => {
    if (!selected || courses.length === 0) return;
    const key = suggestionKey(selected);
    if (asked.current.has(key)) return;
    asked.current.add(key);
    setSuggestions((all) => ({ ...all, [key]: { state: "asking" } }));
    void api.filingSuggestion(selected.id).then((result) => {
      if (!alive.current) return;
      const next: SuggestionState =
        result.kind === "ok"
          ? { state: "answered", result: result.value }
          : {
              state: "problem",
              message:
                result.kind === "error" ? result.message : "No suggestion for this file.",
            };
      setSuggestions((all) => ({ ...all, [key]: next }));
    });
  }, [api, selected, courses.length]);

  function select(document: StoredDocument) {
    setSelectedId(document.id);
    // On a narrow screen the details sit under the list; bring them into view.
    if (window.matchMedia?.("(max-width: 46rem)").matches) {
      detail.current?.scrollIntoView?.({ block: "start" });
    }
  }

  // Up and Down move through the list, like a mail inbox.
  function onListKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const index = ordered.findIndex((document) => document.id === selected?.id);
    const next = ordered[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    setSelectedId(next.id);
    list.current
      ?.querySelector<HTMLButtonElement>(`[data-document-id="${CSS.escape(next.id)}"] button`)
      ?.focus();
  }

  async function onRemoved(name: string) {
    setRemoved(removedNote(name));
    await reload();
    // The removed file's button is gone; keep focus on the page.
    removedLine.current?.focus();
  }

  const unreadable = groups.find((group) => group.id === "attention")?.documents.length ?? 0;

  return (
    <section className="inbox">
      <p className="lede">
        Files that aren't in a course yet. Add each one to a course so you can search it and
        ask about it.
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>

      <p
        ref={removedLine}
        className="removed-note"
        role="status"
        tabIndex={-1}
        hidden={removed === null}
        data-testid="inbox-removed-text"
      >
        {removed}
      </p>

      {load.state === "loading" ? (
        <p className="muted" aria-busy="true">
          Loading the inbox…
        </p>
      ) : null}

      {load.state === "error" ? (
        <div className="notice" role="alert">
          <StatusIcon tone="problem" />
          <p>{load.message}</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setLoad({ state: "loading" });
              void reload();
            }}
            data-testid="inbox-reload-button"
          >
            Try again
          </button>
        </div>
      ) : null}

      {load.state === "ready" && documents.length === 0 ? (
        <div className="empty" data-testid="inbox-empty-region">
          <p className="empty-title">Nothing waiting to be added.</p>
          <p className="muted">Files you import or save without choosing a course land here.</p>
          <a className="button button-primary" href="#/import" data-testid="inbox-import-link">
            Import files
          </a>
        </div>
      ) : null}

      {load.state === "ready" && selected ? (
        <div className="split">
          <div className="split-list" ref={list} onKeyDown={onListKey}>
            <p className="list-count">
              {documents.length === 1 ? "1 file" : `${documents.length} files`}
              {unreadable > 0 ? ` · ${unreadable} couldn't be read` : ""}
            </p>
            <div data-testid="inbox-list-region">
              {groups.map((group) => (
                <section
                  key={group.id}
                  className="group"
                  aria-labelledby={`inbox-group-${group.id}`}
                >
                  <h2 id={`inbox-group-${group.id}`} className="group-title">
                    {group.label}
                    <span className="group-count">{group.documents.length}</span>
                  </h2>
                  <ul className="rows">
                    {group.documents.map((document) => (
                      <li
                        key={document.id}
                        data-testid="inbox-item-row"
                        data-document-id={document.id}
                        data-group={group.id}
                      >
                        <button
                          type="button"
                          className="row"
                          aria-current={document.id === selected.id ? "true" : undefined}
                          onClick={() => select(document)}
                          data-testid="inbox-item-button"
                        >
                          <span className="row-name">{documentName(document)}</span>
                          <span className="row-meta">
                            {group.id === "attention" ? <StatusIcon tone="problem" /> : null}
                            {rowSummary(document, group.id)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
          <article
            className="split-detail"
            ref={detail}
            aria-labelledby="inbox-detail-title"
            data-testid="inbox-detail-region"
          >
            <Detail
              key={selected.id}
              document={selected}
              courses={courses}
              suggestion={suggestions[suggestionKey(selected)]}
              api={api}
              onChanged={reload}
              onRemoved={onRemoved}
              announce={setAnnouncement}
            />
          </article>
        </div>
      ) : null}
    </section>
  );
}

function Detail(props: {
  document: StoredDocument;
  courses: Course[];
  suggestion: SuggestionState | undefined;
  api: InboxApi;
  onChanged: () => Promise<void>;
  onRemoved: (name: string) => Promise<void>;
  announce: (text: string) => void;
}) {
  const { document } = props;
  const name = documentName(document);
  const dates = savedDates(document, todayDay());
  return (
    <>
      <header className="detail-head">
        <h2 id="inbox-detail-title" className="detail-title">
          {name}
        </h2>
        <p className="detail-dates">
          {dates.map((line, index) => (
            <span key={line.label}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              {line.label} {line.value}
            </span>
          ))}
        </p>
      </header>
      <section className="detail-section" aria-labelledby="inbox-detail-course">
        <h3 id="inbox-detail-course" className="section-title">
          Course
        </h3>
        <CourseChooser
          document={document}
          name={name}
          courses={props.courses}
          suggestion={props.suggestion}
          api={props.api}
          onChanged={props.onChanged}
          announce={props.announce}
        />
      </section>
      <section className="detail-section" aria-labelledby="inbox-detail-text">
        <h3 id="inbox-detail-text" className="section-title">
          Text
        </h3>
        <JobList
          jobs={document.jobs}
          onRetry={props.api.retryJob}
          onChanged={() => void props.onChanged()}
          testIdPrefix="inbox-job"
        />
      </section>
      <div className="detail-section">
        <RemoveDocument
          api={props.api}
          documentId={document.id}
          name={name}
          copies={document.copies}
          revision={document.revision}
          currentVersionId={document.currentVersionId}
          onConflict={() => void props.onChanged()}
          onRemoved={(removed) => void props.onRemoved(removed)}
          testIdPrefix="inbox"
        />
      </div>
    </>
  );
}

// One control for choosing the course. The model's suggestion, when there is
// one, is already selected; the student can keep it, pick another course, or
// name a new one. Nothing is added until the button is pressed (rule 10).
function CourseChooser(props: {
  document: StoredDocument;
  name: string;
  courses: Course[];
  suggestion: SuggestionState | undefined;
  api: InboxApi;
  onChanged: () => Promise<void>;
  announce: (text: string) => void;
}) {
  const { document, courses, suggestion } = props;
  const suggested =
    suggestion?.state === "answered" && suggestion.result.status === "suggested"
      ? suggestion.result.suggestion
      : null;
  // The suggested course is listed even if the course list is out of date.
  const options =
    suggested && !courses.some((course) => course.id === suggested.courseId)
      ? [...courses, { id: suggested.courseId, title: suggested.title }]
      : courses;

  const [touched, setTouched] = useState(false);
  const [picked, setPicked] = useState(courses.length === 0 ? NEW_COURSE : "");
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Until the student chooses, follow the suggestion.
  const choice = !touched && suggested ? suggested.courseId : picked;
  const chosen = options.find((course) => course.id === choice) ?? null;
  const newTitle = newName.trim();
  const target: Course | null =
    choice === NEW_COURSE
      ? newTitle === ""
        ? null
        : { id: newCourseId(newTitle, options.map((course) => course.id)), title: newTitle }
      : chosen;

  async function add() {
    if (!target) return;
    setAdding(true);
    setProblem(null);
    const saved = await props.api.editMetadata(document.id, {
      title: document.documentTitle,
      folder: "",
      tags: document.tags,
      authorityNote: document.authorityNote,
      course: target,
      expectedRevision: document.revision,
    });
    setAdding(false);
    if (saved.kind === "ok") {
      props.announce(`Added ${props.name} to ${target.title}.`);
      await props.onChanged();
      return;
    }
    if (saved.kind === "conflict") {
      // Screen rule 4: never overwrite a newer edit. Reload and say so.
      setProblem(
        "This file changed since the inbox loaded, so it wasn't added. The inbox now shows the latest version. Try again.",
      );
      await props.onChanged();
      return;
    }
    setProblem(
      saved.kind === "not-found" ? "This file is no longer in the inbox." : saved.message,
    );
    if (saved.kind === "not-found") await props.onChanged();
  }

  const selectId = `course-${document.id}`;
  return (
    <div className="chooser">
      <label className="visually-hidden" htmlFor={selectId}>
        Course for {props.name}
      </label>
      <div className="select-wrap">
        <select
          id={selectId}
          className="select"
          value={choice}
          onChange={(event) => {
            setTouched(true);
            setPicked(event.target.value);
          }}
          data-testid="inbox-course-select"
        >
          {courses.length > 0 || suggested ? (
            <option value="" disabled>
              Choose a course
            </option>
          ) : null}
          {options.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
          <option value={NEW_COURSE}>New course…</option>
        </select>
      </div>
      <p className="hint" aria-live="polite" data-testid="inbox-suggestion-text">
        {suggestionNote(suggestion, suggested !== null && choice === suggested.courseId, courses.length)}
      </p>
      {choice === NEW_COURSE ? (
        <div className="field">
          <label htmlFor={`${selectId}-name`}>New course name</label>
          <input
            id={`${selectId}-name`}
            className="input"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="e.g. INFO 5940"
            autoComplete="off"
            data-testid="inbox-new-course-input"
          />
        </div>
      ) : null}
      <div className="actions">
        <button
          type="button"
          className="button button-primary"
          onClick={add}
          disabled={!target || adding}
          aria-busy={adding}
          data-testid="inbox-add-button"
        >
          {adding ? "Adding…" : target ? `Add to ${target.title}` : "Add to course"}
        </button>
      </div>
      {problem ? (
        <p className="filing-problem" data-testid="inbox-filing-problem-text">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

// The small line under the course control: what the model did.
export function suggestionNote(
  suggestion: SuggestionState | undefined,
  showingSuggestion: boolean,
  courseCount: number,
): string {
  if (courseCount === 0) return "You have no courses yet. Name one to start.";
  if (!suggestion) return "";
  if (suggestion.state === "asking") return "Looking for a matching course…";
  if (suggestion.state === "problem") return `No suggestion. ${suggestion.message}`;
  const result = suggestion.result;
  switch (result.status) {
    case "suggested":
      return showingSuggestion
        ? "Suggested by the model on this computer."
        : `The model suggested ${result.suggestion.title}.`;
    case "no-model":
      return "No suggestion. The model on this computer isn't running.";
    case "no-match":
      return "No suggestion. None of your courses looks like a match.";
    case "nothing-to-suggest":
      return `No suggestion. ${result.reason}`;
    case "rejected":
      return `No suggestion. The model's answer couldn't be used (${result.error}).`;
  }
}
