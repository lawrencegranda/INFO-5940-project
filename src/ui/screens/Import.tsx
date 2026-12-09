// Import screen (plan Step 6). The student picks files from this computer, or
// drops them, and can choose a course for them; with no course they go to the
// inbox. One result row per file says where it went (screen rule 1, US-02).
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import type { ApiResult, Course, LibraryApi, SaveResult } from "../api.ts";
import {
  createImportMemory,
  newImportIdentity,
  type ImportMemory,
  type PickedHandle,
} from "../import-memory.ts";
import { newCourseId, type JobTone } from "../view.ts";
import { StatusIcon } from "./Document.tsx";

export type ImportApi = Pick<LibraryApi, "save" | "listCourses" | "listInbox" | "readDocument">;

// Opens the file picker and returns the picked files, or none if the student
// closed it. Undefined when the browser has no File System Access picker; the
// screen then uses a plain file input, and every file gets a new identity.
export type PickFiles = () => Promise<PickedHandle[]>;

export type Place =
  | { kind: "inbox" }
  | { kind: "course"; course: Course }
  | { kind: "unknown" };

export type Outcome =
  | { state: "saving" }
  | { state: "saved"; already: boolean; place: Place; chosen: Course | null }
  | { state: "not-saved"; reason: string }
  | { state: "problem"; message: string };

type Row = {
  key: string;
  name: string;
  importIdentity: string;
  // Picked files can be read again from this computer; dropped files cannot.
  handle: PickedHandle | null;
  file: File;
  outcome: Outcome;
};

const NO_COURSE = "";
const NEW_COURSE = "__new__";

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

// What one result row says. Status is the text; the icon only repeats it.
export function outcomeView(outcome: Outcome): {
  tone: JobTone;
  label: string;
  detail: string | null;
} {
  switch (outcome.state) {
    case "saving":
      return { tone: "waiting", label: "Saving…", detail: null };
    case "not-saved":
      return { tone: "problem", label: "Not saved", detail: outcome.reason };
    case "problem":
      return { tone: "problem", label: "Not saved", detail: outcome.message };
    case "saved": {
      const { place, chosen, already } = outcome;
      if (place.kind === "unknown") {
        return {
          tone: "done",
          label: already ? "Already in your library" : "Saved",
          detail: "The page couldn't tell which course it's in.",
        };
      }
      const where = place.kind === "inbox" ? "the inbox" : place.course.title;
      const label = already ? `Already in your library, in ${where}` : `Saved to ${where}`;
      // The library keeps a file in the course it was first added to.
      const moved =
        chosen !== null && (place.kind === "inbox" || place.course.id !== chosen.id);
      return {
        tone: "done",
        label,
        detail: moved ? `It was already in ${where}, so it stays there.` : null,
      };
    }
  }
}

// The save answer does not say which course the document is in: bytes the
// library already has return the existing document, which stays where it was
// first put. So ask the library where it is before saying where it went.
export async function findPlace(
  api: ImportApi,
  documentId: string,
  chosen: Course | null,
): Promise<Place> {
  if (chosen && (await api.readDocument(chosen.id, documentId)).kind === "ok") {
    return { kind: "course", course: chosen };
  }
  const inbox = await api.listInbox();
  if (inbox.kind === "ok" && inbox.value.some((document) => document.id === documentId)) {
    return { kind: "inbox" };
  }
  const courses = await api.listCourses();
  if (courses.kind === "ok") {
    for (const course of courses.value) {
      if (course.id === chosen?.id) continue;
      if ((await api.readDocument(course.id, documentId)).kind === "ok") {
        return { kind: "course", course };
      }
    }
  }
  return { kind: "unknown" };
}

export function Import(props: {
  api: ImportApi;
  memory?: ImportMemory;
  pickFiles?: PickFiles | null;
}) {
  const { api } = props;
  const [memory] = useState(() => props.memory ?? createImportMemory());
  const pickFiles = props.pickFiles === undefined ? chromePicker() : (props.pickFiles ?? undefined);
  const [courses, setCourses] = useState<Course[]>([]);
  const [picked, setPicked] = useState(NO_COURSE);
  const [newName, setNewName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const counter = useRef(0);

  const loadCourses = useCallback(async () => {
    const result = await api.listCourses();
    if (alive.current && result.kind === "ok") setCourses(result.value);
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

  function update(key: string, outcome: Outcome, file?: File) {
    setRows((all) =>
      all.map((row) => (row.key === key ? { ...row, outcome, file: file ?? row.file } : row)),
    );
  }

  async function save(row: Row, file: File, target: Course | null) {
    update(row.key, { state: "saving" }, file);
    let saved: ApiResult<SaveResult>;
    try {
      saved = await api.save({
        place: { kind: "local", importIdentity: row.importIdentity, displayName: row.name },
        bytes: new Uint8Array(await file.arrayBuffer()),
        course: target,
      });
    } catch {
      saved = { kind: "error", message: "The page couldn't read this file from your computer." };
    }
    if (!alive.current) return;
    if (saved.kind !== "ok") {
      update(row.key, {
        state: "problem",
        message: saved.kind === "error" ? saved.message : "The library couldn't save this file.",
      });
      return;
    }
    if (!saved.value.stored) {
      // Screen rule 1: nothing was stored, so the file is not in the inbox.
      update(row.key, { state: "not-saved", reason: saved.value.reason });
      return;
    }
    const place = await findPlace(api, saved.value.documentId, target);
    if (!alive.current) return;
    update(row.key, {
      state: "saved",
      already: saved.value.jobId === null,
      place,
      chosen: target,
    });
  }

  // Each file is a row at once; files are then saved one at a time, in order.
  async function importFiles(
    files: Array<{ name: string; handle: PickedHandle | null; read: () => Promise<File> }>,
  ) {
    if (files.length === 0) return;
    const target = course;
    const batch: Array<{ row: Row; read: () => Promise<File> }> = [];
    for (const entry of files) {
      const importIdentity = entry.handle
        ? await memory.identityFor(entry.handle)
        : newImportIdentity();
      counter.current += 1;
      batch.push({
        read: entry.read,
        row: {
          key: `row-${counter.current}`,
          name: entry.name,
          importIdentity,
          handle: entry.handle,
          file: new File([], entry.name),
          outcome: { state: "saving" },
        },
      });
    }
    if (!alive.current) return;
    setRows((all) => [...batch.map((item) => item.row), ...all]);
    setAnnouncement(files.length === 1 ? "Importing 1 file." : `Importing ${files.length} files.`);
    for (const item of batch) {
      let file: File;
      try {
        file = await item.read();
      } catch {
        update(item.row.key, {
          state: "problem",
          message: "The page couldn't read this file from your computer.",
        });
        continue;
      }
      await save(item.row, file, target);
    }
    if (!alive.current) return;
    setAnnouncement("Import finished.");
    if (target && !courses.some((entry) => entry.id === target.id)) {
      await loadCourses();
      if (alive.current) {
        setPicked(target.id);
        setNewName("");
      }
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
    await importFiles(
      handles.map((handle) => ({ name: handle.name, handle, read: () => handle.getFile() })),
    );
  }

  function importPlain(list: FileList | null) {
    const files = Array.from(list ?? []);
    void importFiles(
      files.map((file) => ({ name: file.name, handle: null, read: async () => file })),
    );
  }

  // A picked file is read again from this computer with its remembered
  // identity, so changed bytes become a new version of the same file.
  async function importAgain(row: Row) {
    let file = row.file;
    if (row.handle) {
      try {
        await askToRead(row.handle);
        file = await row.handle.getFile();
      } catch {
        update(row.key, {
          state: "problem",
          message: "The page can't open this file any more. It may have been moved or deleted.",
        });
        return;
      }
    }
    await save(row, file, course);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (needsName) return;
    importPlain(event.dataTransfer?.files ?? null);
  }

  const selectId = "import-course";
  return (
    <section className="import">
      <p className="lede">
        Add files from your computer. Choose a course for them, or leave it empty and they go
        to your inbox.
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
      <div className="split">
        <div
          className="import-panel"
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
          <div className="field">
            <label htmlFor={selectId}>Course</label>
            <div className="select-wrap">
              <select
                id={selectId}
                className="select"
                value={picked}
                onChange={(event) => setPicked(event.target.value)}
                data-testid="import-course-select"
              >
                <option value={NO_COURSE}>No course (inbox)</option>
                {courses.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.title}
                  </option>
                ))}
                <option value={NEW_COURSE}>New course…</option>
              </select>
            </div>
          </div>
          {picked === NEW_COURSE ? (
            <div className="field">
              <label htmlFor={`${selectId}-name`}>New course name</label>
              <input
                id={`${selectId}-name`}
                className="input"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="e.g. INFO 5940"
                autoComplete="off"
                data-testid="import-new-course-input"
              />
            </div>
          ) : null}
          <button
            type="button"
            className="button button-primary"
            onClick={() => void choose()}
            disabled={needsName}
            data-testid="import-choose-button"
          >
            Choose files
          </button>
          <p className="hint">
            {needsName
              ? "Name the new course first."
              : dragging
                ? "Drop to import."
                : "Or drop files here."}
          </p>
          {problem ? (
            <p className="filing-problem" role="alert">
              {problem}
            </p>
          ) : null}
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              importPlain(event.target.files);
              event.target.value = "";
            }}
            data-testid="import-file-input"
          />
        </div>

        <section className="import-results" aria-labelledby="import-results-title">
          <h2 id="import-results-title" className="group-title">
            Imported
            {rows.length > 0 ? <span className="group-count">{rows.length}</span> : null}
          </h2>
          {rows.length === 0 ? (
            <p className="import-empty muted">Files you import show up here.</p>
          ) : (
            <ul className="rows">
              {rows.map((row) => (
                <ResultRow
                  key={row.key}
                  row={row}
                  onAgain={() => void importAgain(row)}
                  disabled={needsName}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}

// Chrome asks the student before a remembered file is read again.
async function askToRead(handle: PickedHandle) {
  const withPermission = handle as PickedHandle & {
    queryPermission?: (options: { mode: "read" }) => Promise<PermissionState>;
    requestPermission?: (options: { mode: "read" }) => Promise<PermissionState>;
  };
  if (!withPermission.queryPermission || !withPermission.requestPermission) return;
  if ((await withPermission.queryPermission({ mode: "read" })) === "granted") return;
  if ((await withPermission.requestPermission({ mode: "read" })) !== "granted") {
    throw new Error("Permission was not given.");
  }
}

function ResultRow(props: { row: Row; onAgain: () => void; disabled: boolean }) {
  const { row } = props;
  const view = outcomeView(row.outcome);
  const saving = row.outcome.state === "saving";
  // A picked file can always be read again. A dropped file can only be sent
  // again when sending it failed.
  const again = row.handle
    ? "Import again"
    : row.outcome.state === "problem"
      ? "Try again"
      : null;
  return (
    <li className="import-row" data-testid="import-result-row" data-state={row.outcome.state}>
      <StatusIcon tone={view.tone} />
      <div className="import-row-body">
        <div className="import-row-line">
          <p className="row-name" title={row.name}>
            {row.name}
          </p>
          {again && !saving ? (
            <button
              type="button"
              className="link-button"
              onClick={props.onAgain}
              disabled={props.disabled}
              data-testid="import-again-button"
            >
              {again}
            </button>
          ) : null}
        </div>
        <p className="import-row-status" data-testid="import-result-status-text">
          {view.label}
        </p>
        {view.detail ? (
          <p className="job-reason" data-testid="import-result-reason-text">
            {view.detail}
          </p>
        ) : null}
      </div>
    </li>
  );
}
