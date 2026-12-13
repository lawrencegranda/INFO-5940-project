// Step 12a: "Imported before" on the Import page. Every file imported from this
// computer, newest first, and where it went: a course or the inbox. Read from
// the library, so it is still there after a reload (unlike the results of one
// visit above it). Uses only routes that exist: the inbox, the course list and
// each course's files.
import { useEffect, useState, type CSSProperties } from "react";
import type { Course, LibraryApi } from "../api.ts";
import { courseColours } from "../course-colours.ts";
import { courseShortName, dayLabel, importedBefore, todayDay, type ImportedFile } from "../view.ts";
import { documentHref } from "./Document.tsx";

export type HistoryApi = Pick<LibraryApi, "listInbox" | "listCourses" | "listCourseDocuments">;

const FIRST = 20;

type Load =
  | { kind: "loading" }
  | { kind: "off" }
  | { kind: "ok"; files: ImportedFile[]; courses: Course[] };

export function ImportHistory(props: { api: HistoryApi; refresh: string }) {
  const { api } = props;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [inbox, courses] = await Promise.all([api.listInbox(), api.listCourses()]);
      if (!live) return;
      if (inbox.kind !== "ok" || courses.kind !== "ok") {
        setLoad({ kind: "off" });
        return;
      }
      const lists = await Promise.all(
        courses.value.map(async (course) => {
          const read = await api.listCourseDocuments(course.id);
          return { courseId: course.id, documents: read.kind === "ok" ? read.value : [] };
        }),
      );
      if (!live) return;
      setLoad({
        kind: "ok",
        files: importedBefore([{ courseId: null, documents: inbox.value }, ...lists]),
        courses: courses.value,
      });
    })();
    return () => {
      live = false;
    };
  }, [api, props.refresh]);

  if (load.kind === "loading") return null;
  if (load.kind === "off") {
    return (
      <section className="history" aria-labelledby="history-title" data-testid="import-history-region">
        <h2 id="history-title">Imported before</h2>
        <p className="nothing" data-testid="import-history-off-text">
          The library isn't answering, so earlier imports can't be listed.
        </p>
      </section>
    );
  }
  const colours = courseColours(load.courses.map((course) => course.id));
  const named = new Map(load.courses.map((course) => [course.id, course]));
  const shown = all ? load.files : load.files.slice(0, FIRST);
  const today = todayDay();
  return (
    <section className="history" aria-labelledby="history-title" data-testid="import-history-region">
      <h2 id="history-title">
        Imported before <span className="count">{load.files.length}</span>
      </h2>
      {load.files.length === 0 ? (
        <p className="nothing" data-testid="import-history-empty-text">
          Files you import will be listed here, with the course or inbox each one went to.
        </p>
      ) : (
        <ul className="result-list history-list">
          {shown.map((file) => {
            const course = file.courseId ? named.get(file.courseId) : undefined;
            const href = file.courseId ? documentHref(file.courseId, file.documentId) : "#/inbox";
            return (
              <li key={file.documentId} data-testid="import-history-row">
                <a className="history-row" href={href} title={file.name}>
                  <span className="history-name" data-testid="import-history-name-text">
                    {file.name}
                  </span>
                  <span className="history-where" data-testid="import-history-where-text">
                    {course ? (
                      <>
                        <span
                          className="dot"
                          style={{ "--c": colours.get(course.id) } as CSSProperties}
                          aria-hidden="true"
                        />
                        {courseShortName(course.title)}
                      </>
                    ) : (
                      "Inbox"
                    )}
                    <span aria-hidden="true"> · </span>
                    {dayLabel(file.firstSaved, today)}
                  </span>
                </a>
              </li>
            );
          })}
          {load.files.length > FIRST ? (
            <li className="result-more">
              <button
                type="button"
                className="link-button"
                onClick={() => setAll((value) => !value)}
                data-testid="import-history-more-button"
              >
                {all ? "Show fewer" : `Show all ${load.files.length}`}
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
