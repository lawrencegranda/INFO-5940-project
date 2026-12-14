// A saved file's details (plan Step 8, screen rule 4): its title, course,
// folder, tags, and the student's own note. They show in the saved file
// page's side panel; "Edit" opens the form in place and "Cancel" closes it
// (rule 20). Every save sends every field with the revision the form was
// loaded from. A stale save gets 409: nothing is overwritten, the page reloads
// the newer details into the form, and says so. Moving a file to the inbox
// clears its folder, because an inbox file has none.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Course, LibraryApi, StoredDocument } from "../api.ts";
import { documentName, formatTags, newCourseId, parseTags } from "../view.ts";

export type MetadataApi = Pick<LibraryApi, "editMetadata">;

// Select values that no course id can take: ids made by the page are lower
// case letters, digits and hyphens.
const INBOX = "__inbox__";
const NEW_COURSE = "__new__";

export function DocumentDetails(props: {
  api: MetadataApi;
  document: StoredDocument;
  // The student's courses, for the course control.
  courses: readonly Course[];
  // After a save that keeps the file in this course. The page reloads.
  onSaved: () => Promise<void>;
  // After a save that moved the file: to another course, or to the inbox
  // (`null`). The page opens the file's new place.
  onMoved: (course: Course | null) => void;
  // Shown under the details when the form is closed: the remove action
  // (follow-up Step 2).
  removal?: ReactNode;
}) {
  const { document } = props;
  const [editing, setEditing] = useState(false);
  // One line for the student after a save or a 409.
  const [note, setNote] = useState<{ text: string; tone: "saved" | "changed" } | null>(null);
  const formId = useId();
  const course = props.courses.find((entry) => entry.id === document.courseId) ?? null;

  return (
    <section className="rail-part details" aria-labelledby="document-details-title" data-testid="document-details-region">
      <div className="rail-head">
        <h2 className="rail-title" id="document-details-title">
          Details
        </h2>
        <button
          type="button"
          className="link-button"
          aria-expanded={editing}
          aria-controls={formId}
          onClick={() => {
            setEditing((open) => !open);
            setNote(null);
          }}
          data-testid="details-edit-button"
        >
          {editing ? "Cancel" : "Edit"}
        </button>
      </div>
      {editing ? (
        // A newer revision remounts the form with the newer values.
        <DetailsForm
          key={document.revision}
          id={formId}
          api={props.api}
          document={document}
          courses={props.courses}
          changed={note?.tone === "changed" ? note.text : null}
          onSaved={async () => {
            setEditing(false);
            setNote({ text: "Details saved.", tone: "saved" });
            await props.onSaved();
          }}
          onChanged={async () => {
            setNote({
              text: "These details changed since you opened them, so your changes weren't saved. The form now shows the newer details.",
              tone: "changed",
            });
            await props.onSaved();
          }}
          onMoved={props.onMoved}
        />
      ) : (
        <>
          <dl className="details-list">
            <div>
              <dt>Course</dt>
              <dd data-testid="details-course-text">{course ? course.title : document.courseId ?? "Inbox"}</dd>
            </div>
            <div>
              <dt>Folder</dt>
              <dd data-testid="details-folder-text">{document.folder || <span className="muted">None</span>}</dd>
            </div>
            <div>
              <dt>Tags</dt>
              <dd data-testid="details-tags-text">
                {document.tags.length > 0 ? formatTags(document.tags) : <span className="muted">None</span>}
              </dd>
            </div>
            <div>
              <dt>Your note</dt>
              <dd data-testid="details-note-text">
                {document.authorityNote || <span className="muted">None</span>}
              </dd>
            </div>
          </dl>
          <p className="hint" role="status" data-testid="details-saved-text">
            {note?.tone === "saved" ? note.text : ""}
          </p>
          {props.removal}
        </>
      )}
    </section>
  );
}

function DetailsForm(props: {
  id: string;
  api: MetadataApi;
  document: StoredDocument;
  courses: readonly Course[];
  changed: string | null;
  onSaved: () => Promise<void>;
  onChanged: () => Promise<void>;
  onMoved: (course: Course | null) => void;
}) {
  const { document, courses } = props;
  const [title, setTitle] = useState(document.documentTitle);
  const [choice, setChoice] = useState(document.courseId ?? INBOX);
  const [newName, setNewName] = useState("");
  const [folder, setFolder] = useState(document.folder);
  const [tags, setTags] = useState(formatTags(document.tags));
  const [ownNote, setOwnNote] = useState(document.authorityNote);
  const [saving, setSaving] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const top = useRef<HTMLParagraphElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const field = (name: string) => `${props.id}-${name}`;

  // A 409 reloads the form; move focus to the line that says why.
  useEffect(() => {
    if (props.changed) top.current?.focus();
  }, [props.changed]);

  // The file's own course stays listed even if the course list is out of date.
  const options =
    document.courseId && !courses.some((course) => course.id === document.courseId)
      ? [...courses, { id: document.courseId, title: document.courseId }]
      : courses;
  const toInbox = choice === INBOX;

  async function save(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (choice === NEW_COURSE && name === "") {
      setNameMissing(true);
      nameInput.current?.focus();
      return;
    }
    const course: Course | null = toInbox
      ? null
      : choice === NEW_COURSE
        ? { id: newCourseId(name, options.map((entry) => entry.id)), title: name }
        : (options.find((entry) => entry.id === choice) ?? null);
    setSaving(true);
    setProblem(null);
    // Screen rule 4: every field, every time, with the loaded revision.
    const saved = await props.api.editMetadata(document.id, {
      title: title.trim(),
      folder: course === null ? "" : folder.trim(),
      tags: parseTags(tags),
      authorityNote: ownNote.trim(),
      course,
      expectedRevision: document.revision,
    });
    setSaving(false);
    if (saved.kind === "ok") {
      if (saved.value.courseId === document.courseId) await props.onSaved();
      else props.onMoved(course);
      return;
    }
    if (saved.kind === "conflict") {
      await props.onChanged();
      return;
    }
    if (saved.kind === "not-found") {
      setProblem("This file is no longer in the library.");
      return;
    }
    setProblem(`Your changes weren't saved. ${saved.message}`);
  }

  return (
    <form id={props.id} className="details-form" onSubmit={save} noValidate data-testid="details-form">
      {props.changed ? (
        <p ref={top} className="details-changed" role="alert" tabIndex={-1} data-testid="details-changed-text">
          {props.changed}
        </p>
      ) : null}
      <div className="field">
        <label htmlFor={field("title")}>Title</label>
        <input
          id={field("title")}
          className="input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={documentName({ documentTitle: "", places: document.places })}
          autoComplete="off"
          aria-describedby={field("title-hint")}
          data-testid="details-title-input"
        />
        <p className="hint" id={field("title-hint")}>
          Leave empty to use the file's name.
        </p>
      </div>
      <div className="field">
        <label htmlFor={field("course")}>Course</label>
        <div className="select-wrap">
          <select
            id={field("course")}
            className="select"
            value={choice}
            onChange={(event) => {
              setChoice(event.target.value);
              setNameMissing(false);
            }}
            data-testid="details-course-select"
          >
            {options.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
            <option value={NEW_COURSE}>New course…</option>
            <option value={INBOX}>Inbox (choose a course later)</option>
          </select>
        </div>
      </div>
      {choice === NEW_COURSE ? (
        <div className="field">
          <label htmlFor={field("new-course")}>New course name</label>
          <input
            ref={nameInput}
            id={field("new-course")}
            className="input"
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value);
              setNameMissing(false);
            }}
            placeholder="e.g. INFO 5940"
            autoComplete="off"
            aria-invalid={nameMissing}
            aria-describedby={nameMissing ? field("new-course-error") : undefined}
            data-testid="details-new-course-input"
          />
          {nameMissing ? (
            <p className="field-error" id={field("new-course-error")} data-testid="details-new-course-error-text">
              Name the new course.
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="field">
        <label htmlFor={field("folder")}>Folder</label>
        <input
          id={field("folder")}
          className="input"
          value={toInbox ? "" : folder}
          onChange={(event) => setFolder(event.target.value)}
          disabled={toInbox}
          placeholder={toInbox ? "" : "e.g. Week 14"}
          autoComplete="off"
          aria-describedby={toInbox ? field("folder-hint") : undefined}
          data-testid="details-folder-input"
        />
        {toInbox ? (
          <p className="hint" id={field("folder-hint")} data-testid="details-folder-hint-text">
            Files in the inbox have no folder.
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor={field("tags")}>Tags</label>
        <input
          id={field("tags")}
          className="input"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          autoComplete="off"
          aria-describedby={field("tags-hint")}
          data-testid="details-tags-input"
        />
        <p className="hint" id={field("tags-hint")}>
          Separate tags with commas.
        </p>
      </div>
      <div className="field">
        <label htmlFor={field("note")}>Your note</label>
        <input
          id={field("note")}
          className="input"
          value={ownNote}
          onChange={(event) => setOwnNote(event.target.value)}
          autoComplete="off"
          aria-describedby={field("note-hint")}
          data-testid="details-note-input"
        />
        <p className="hint" id={field("note-hint")}>
          Your own label, such as "From the instructor". It doesn't change which date the page shows.
        </p>
      </div>
      {problem ? (
        <p className="details-changed" role="alert" data-testid="details-problem-text">
          {problem}
        </p>
      ) : null}
      <button
        type="submit"
        className="button button-primary"
        disabled={saving}
        aria-busy={saving}
        data-testid="details-save-button"
      >
        {saving ? "Saving…" : "Save details"}
      </button>
    </form>
  );
}
