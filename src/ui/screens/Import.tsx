// Import screen (plan Step 6, revised with Iris on 2026-12-09). "Add to"
// picks a course or the inbox; the drop area takes files and folders; the
// results below say where every file went (screen rules 1 and 13, US-02).
// The import itself runs in `import-queue.ts`, so it keeps going while the
// student is on another screen.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type ReactNode,
} from "react";
import type { Course, LibraryApi } from "../api.ts";
import type { PickedHandle } from "../import-memory.ts";
import {
  countRows,
  filesFromEntries,
  groupOf,
  statusText,
  summaryLine,
  type DroppedEntry,
  type ImportEntry,
  type ImportQueue,
  type ImportRow,
  type ResultGroup,
} from "../import-queue.ts";
import { newCourseId, type JobTone } from "../view.ts";
import { StatusIcon } from "./Document.tsx";
import { ImportHistory, type HistoryApi } from "./ImportHistory.tsx";

// Opens the file picker and returns the picked files, or none if the student
// closed it. Undefined when the browser has no File System Access picker; the
// screen then uses a plain file input, and every file gets a new identity.
export type PickFiles = () => Promise<PickedHandle[]>;

const NO_COURSE = "";
const NEW_COURSE = "__new__";

// Above this many files the results get filters, search, and groups.
export const TOOLS_FROM = 10;
// Rows each group shows under "All", and rows per page under one filter.
const PREVIEW = 5;
const PAGE = 50;

// Problems first, then what is still going, then what is done. "Waiting" is
// a group to open, not a filter: nobody browses the queue.
const GROUPS: ReadonlyArray<{
  id: ResultGroup;
  label: string;
  tone: JobTone;
  filter: boolean;
  open: boolean;
}> = [
  { id: "failed", label: "Not saved", tone: "problem", filter: true, open: true },
  { id: "waiting", label: "Waiting", tone: "waiting", filter: false, open: false },
  { id: "saved", label: "Saved", tone: "done", filter: true, open: true },
  { id: "already", label: "Already saved", tone: "done", filter: true, open: true },
];

const toneOf = (group: ResultGroup) => GROUPS.find((entry) => entry.id === group)!.tone;
const n = (value: number) => value.toLocaleString("en-US");

// Chrome's picker. Closing it without picking is not a problem.
function chromePicker(): PickFiles | undefined {
  const open = (
    window as unknown as {
      showOpenFilePicker?: (options: { multiple: boolean }) => Promise<PickedHandle[]>;
    }
  ).showOpenFilePicker;
  if (typeof open !== "function") return undefined;
  return async () => {
    try {
      return await open.call(window, { multiple: true });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return [];
      throw error;
    }
  };
}

export function Import(props: {
  // The history routes are optional so a screen given only the course list
  // (as some tests are) still works; the frame passes the whole client.
  api: Pick<LibraryApi, "listCourses"> & Partial<HistoryApi>;
  queue: ImportQueue;
  pickFiles?: PickFiles | null;
}) {
  const { api, queue } = props;
  const pickFiles = props.pickFiles === undefined ? chromePicker() : (props.pickFiles ?? undefined);
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [courses, setCourses] = useState<Course[]>([]);
  const [picked, setPicked] = useState(NO_COURSE);
  const [newName, setNewName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  // Courses named on this screen stay listed even if a course list that was
  // asked for earlier arrives later without them.
  const made = useRef<Course[]>([]);
  const loadCourses = useCallback(async () => {
    const result = await api.listCourses();
    if (!alive.current || result.kind !== "ok") return;
    const missing = made.current.filter(
      (course) => !result.value.some((entry) => entry.id === course.id),
    );
    setCourses([...result.value, ...missing]);
  }, [api]);

  useEffect(() => {
    alive.current = true;
    void loadCourses();
    return () => {
      alive.current = false;
    };
  }, [loadCourses]);

  const newTitle = newName.trim();
  const course: Course | null =
    picked === NEW_COURSE
      ? newTitle === ""
        ? null
        : { id: newCourseId(newTitle, courses.map((entry) => entry.id)), title: newTitle }
      : (courses.find((entry) => entry.id === picked) ?? null);
  const needsName = picked === NEW_COURSE && course === null;

  function start(entries: ImportEntry[]) {
    if (entries.length === 0 || needsName) return;
    void queue.add(entries, course);
    // A course named here is listed in "Add to" and chosen from now on. The
    // library makes it with the first file saved into it.
    if (course && !courses.some((entry) => entry.id === course.id)) {
      made.current.push(course);
      setCourses((all) => [...all, course]);
      setPicked(course.id);
      setNewName("");
    }
  }

  async function choose() {
    setProblem(null);
    if (!pickFiles) {
      input.current?.click();
      return;
    }
    let handles: PickedHandle[];
    try {
      handles = await pickFiles();
    } catch {
      setProblem("The file picker didn't open. Try again, or drop the files here.");
      return;
    }
    start(handles.map((handle) => ({ name: handle.name, path: "", handle, file: null })));
  }

  function plainFiles(list: FileList | null): ImportEntry[] {
    return Array.from(list ?? []).map((file) => ({ name: file.name, path: "", handle: null, file }));
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (needsName) return;
    const transfer = event.dataTransfer;
    // Folder entries must be taken before the drop event ends.
    const entries = Array.from(transfer?.items ?? [])
      .map((item) => (item.webkitGetAsEntry?.() ?? null) as unknown as DroppedEntry | null)
      .filter((entry): entry is DroppedEntry => entry !== null);
    if (entries.length > 0) {
      void filesFromEntries(entries).then(start);
    } else {
      start(plainFiles(transfer?.files ?? null));
    }
  }

  return (
    <section className="import">
      <p className="lede">Add files from your computer to your library.</p>

      <div className="import-to">
        <label htmlFor="import-course">Add to</label>
        <div className="select-wrap">
          <select
            id="import-course"
            className="select"
            value={picked}
            onChange={(event) => setPicked(event.target.value)}
            data-testid="import-course-select"
          >
            <option value={NO_COURSE}>Inbox (choose a course later)</option>
            {courses.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
              </option>
            ))}
            <option value={NEW_COURSE}>New course…</option>
          </select>
        </div>
        {picked === NEW_COURSE ? (
          <>
            <label htmlFor="import-course-name">Name</label>
            <input
              id="import-course-name"
              className="input"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="e.g. INFO 5940"
              autoComplete="off"
              data-testid="import-new-course-input"
            />
          </>
        ) : null}
      </div>

      <div
        className="drop"
        data-dragging={dragging ? "true" : undefined}
        onDragOver={(event) => {
          event.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={onDrop}
        data-testid="import-drop-region"
      >
        <svg className="drop-icon" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          <path
            d="M16 20V6M10 12l6-6 6 6M6 20v4a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <p className="drop-title">{dragging ? "Drop to import" : "Drop files or folders here"}</p>
        <p className="muted">or</p>
        <button
          type="button"
          className="button button-primary"
          onClick={() => void choose()}
          disabled={needsName}
          data-testid="import-choose-button"
        >
          Choose files
        </button>
        <p className="drop-note">
          {needsName ? "Name the new course first." : "Files stay on this computer."}
        </p>
        {problem ? (
          <p className="drop-note" role="alert">
            {problem}
          </p>
        ) : null}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            start(plainFiles(event.target.files));
            event.target.value = "";
          }}
          data-testid="import-file-input"
        />
      </div>

      {snapshot.rows.length > 0 ? (
        <Results
          rows={snapshot.rows}
          running={snapshot.running}
          unreachable={snapshot.unreachable}
          queue={queue}
        />
      ) : null}

      {api.listInbox && api.listCourseDocuments ? (
        <ImportHistory
          api={api as HistoryApi}
          // Read again when an import finishes, so new files appear.
          refresh={`${snapshot.running}:${snapshot.rows.filter((row) => row.state === "saved" || row.state === "already").length}`}
        />
      ) : null}
    </section>
  );
}

function Results(props: {
  rows: readonly ImportRow[];
  running: boolean;
  unreachable: boolean;
  queue: ImportQueue;
}) {
  const { rows, running, queue } = props;
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<"all" | ResultGroup>("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [groupsOpen, setGroupsOpen] = useState<Record<ResultGroup, boolean>>(
    () => Object.fromEntries(GROUPS.map((group) => [group.id, group.open])) as Record<
      ResultGroup,
      boolean
    >,
  );
  const search = useRef<HTMLInputElement>(null);

  const counts = countRows(rows);
  const summary = summaryLine(rows, counts, running, props.unreachable);
  const tools = rows.length > TOOLS_FROM;
  const needle = query.trim().toLowerCase();
  const matching = needle
    ? rows.filter((row) => `${row.path}${row.name}`.toLowerCase().includes(needle))
    : rows;
  const byGroup = (group: ResultGroup) => matching.filter((row) => groupOf(row) === group);
  const filters = GROUPS.filter((group) => group.filter && counts[group.id] > 0);
  // A filter whose files all moved on (after "Try all again") falls back to All.
  const active = filter !== "all" && counts[filter] === 0 ? "all" : filter;

  // Screen readers hear how an import ended, not every number on the way.
  // Results already on screen when the student comes back are not read again.
  const [announcement, setAnnouncement] = useState("");
  const announced = useRef(summary);
  useEffect(() => {
    if (running || summary === announced.current) return;
    announced.current = summary;
    setAnnouncement(summary);
  }, [running, summary]);

  function choose(next: "all" | ResultGroup) {
    setFilter(next);
    setShown(PAGE);
  }

  const tryAll =
    counts.failed > 0 ? (
      <button
        type="button"
        className="link-button"
        onClick={() => queue.retryFailed()}
        data-testid="import-try-all-button"
      >
        Try all again
      </button>
    ) : null;

  let list: ReactNode;
  if (needle && matching.length === 0) {
    list = (
      <p className="nothing">
        No files match “{query.trim()}”.
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setQuery("");
            search.current?.focus();
          }}
          data-testid="import-clear-search-button"
        >
          Clear search
        </button>
      </p>
    );
  } else if (!tools) {
    // A small import is one plain list, problems first.
    list = <RowList rows={GROUPS.flatMap((group) => byGroup(group.id))} />;
  } else if (active === "all") {
    list = GROUPS.map((group) => {
      const groupRows = byGroup(group.id);
      if (groupRows.length === 0) return null;
      const isOpen = groupsOpen[group.id];
      const more =
        group.filter && groupRows.length > PREVIEW ? (
          <button
            type="button"
            className="link-button"
            onClick={() => choose(group.id)}
            data-testid="import-show-all-button"
          >
            Show all {n(groupRows.length)}
          </button>
        ) : null;
      return (
        <section key={group.id} className="result-group" aria-label={group.label}>
          <div className="result-group-head">
            <Toggle
              open={isOpen}
              controls={`import-group-${group.id}`}
              onClick={() => setGroupsOpen((all) => ({ ...all, [group.id]: !all[group.id] }))}
              testId={`import-group-${group.id}-toggle`}
            >
              {group.label} <span className="count">{n(groupRows.length)}</span>
            </Toggle>
            {group.id === "failed" ? tryAll : null}
          </div>
          {isOpen ? (
            <RowList
              id={`import-group-${group.id}`}
              rows={groupRows.slice(0, group.filter ? PREVIEW : PAGE)}
              more={more}
            />
          ) : null}
        </section>
      );
    });
  } else {
    const groupRows = byGroup(active);
    const left = groupRows.length - shown;
    list = (
      <>
        {active === "failed" ? <div className="result-group-head end">{tryAll}</div> : null}
        <RowList
          rows={groupRows.slice(0, shown)}
          more={
            left > 0 || shown > PAGE ? (
              <>
                {left > 0 ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setShown((count) => count + PAGE)}
                    data-testid="import-show-more-button"
                  >
                    Show {n(Math.min(PAGE, left))} more
                  </button>
                ) : null}
                {/* Screen rule 20: what opens can close again. */}
                {shown > PAGE ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setShown(PAGE)}
                    data-testid="import-show-fewer-button"
                  >
                    Show fewer
                  </button>
                ) : null}
              </>
            ) : null
          }
        />
      </>
    );
  }

  return (
    <section className="results" aria-labelledby="import-results-title">
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
      <div className="results-head">
        <Toggle
          open={open}
          controls="import-results-body"
          onClick={() => setOpen((value) => !value)}
          testId="import-results-toggle"
          large
        >
          <span id="import-results-title">
            Imported <span className="count">{n(counts.total)}</span>
          </span>
        </Toggle>
        {running ? (
          <button
            type="button"
            className="link-button"
            onClick={() => queue.stop()}
            data-testid="import-stop-button"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="link-button"
            onClick={() => queue.clear()}
            data-testid="import-clear-button"
          >
            Clear list
          </button>
        )}
      </div>
      <div className="progress">
        <p className="progress-line" data-testid="import-summary-text">
          {props.unreachable && !running ? <StatusIcon tone="problem" /> : null}
          {summary}
        </p>
        {running ? (
          <div
            className="progress-bar"
            role="progressbar"
            aria-label="Import progress"
            aria-valuemin={0}
            aria-valuemax={counts.total}
            aria-valuenow={counts.total - counts.waiting}
          >
            <span style={{ width: `${((counts.total - counts.waiting) / counts.total) * 100}%` }} />
          </div>
        ) : null}
      </div>

      {open ? (
        <div id="import-results-body">
          {tools ? (
            <div className="toolbar">
              <div className="filters" role="group" aria-label="Show">
                {[{ id: "all" as const, label: "All", count: matching.length }, ...filters.map((group) => ({ id: group.id, label: group.label, count: byGroup(group.id).length }))].map(
                  (item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="filter"
                      aria-pressed={active === item.id}
                      onClick={() => choose(item.id)}
                      data-testid={`import-filter-${item.id}-button`}
                    >
                      {item.label} <span className="count">{n(item.count)}</span>
                    </button>
                  ),
                )}
              </div>
              <div className="search">
                <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                  <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.75" />
                  <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
                <label className="visually-hidden" htmlFor="import-find">
                  Find a file
                </label>
                <input
                  ref={search}
                  id="import-find"
                  className="input"
                  type="search"
                  placeholder="Find a file"
                  autoComplete="off"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setShown(PAGE);
                  }}
                  data-testid="import-search-input"
                />
              </div>
            </div>
          ) : null}
          {list}
        </div>
      ) : null}
    </section>
  );
}

function Toggle(props: {
  open: boolean;
  controls: string;
  onClick: () => void;
  testId: string;
  large?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="toggle"
      aria-expanded={props.open}
      aria-controls={props.controls}
      onClick={props.onClick}
      data-testid={props.testId}
    >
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
      <span className={props.large ? "toggle-title" : "toggle-title toggle-title-sm"}>
        {props.children}
      </span>
    </button>
  );
}

function RowList(props: { rows: readonly ImportRow[]; id?: string; more?: ReactNode }) {
  return (
    <ul className="result-list" id={props.id}>
      {props.rows.map((row) => (
        <li
          key={row.key}
          className="result"
          data-state={row.state}
          data-testid="import-result-row"
        >
          <StatusIcon tone={toneOf(groupOf(row))} />
          <div className="result-text">
            <p className="result-name" title={row.name} data-testid="import-result-name-text">
              {row.name}
            </p>
            <p className="result-status" data-testid="import-result-status-text">
              {statusText(row)}
            </p>
          </div>
        </li>
      ))}
      {props.more ? <li className="result-more">{props.more}</li> : null}
    </ul>
  );
}
