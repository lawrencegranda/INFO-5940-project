// Document screen parts. Step 5 adds the job status list, used by the inbox.
// Step 7 adds the parts every course page shares (the main area and side
// panel, breadcrumbs, loading) and the saved file page: the saved copy, where
// it came from, the dates found in it, its saved copies, its notices, and its
// jobs. Screen rules 2, 3, 5, 8, 9, 21, and 22; US-07, US-12, US-23.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type {
  ApiResult,
  Course,
  DocumentJob,
  LibraryApi,
  LibraryJob,
  MergeCandidate,
  StoredDocument,
  StoredVersion,
} from "../api.ts";
import {
  todayDay,
  courseItems,
  dayLabel,
  documentName,
  fileSource,
  itemName,
  jobView,
  originalView,
  placeName,
  quoteExcerpt,
  savedDates,
  shortDay,
  siteName,
  webPlace,
  type JobTone,
  type OriginalView,
} from "../view.ts";
import { leaveNote } from "../leave-note.ts";
import { DocumentDetails } from "./Metadata.tsx";
import { RemoveDocument, removedNote } from "./Remove.tsx";

export type RetryJob = (jobId: string) => Promise<ApiResult<LibraryJob>>;

export function JobList(props: {
  jobs: readonly DocumentJob[];
  onRetry: RetryJob;
  // Called after a retry so the owner can reload the document.
  onChanged: () => void;
  testIdPrefix: string;
}) {
  if (props.jobs.length === 0) {
    return <p className="muted">No processing has started for this file.</p>;
  }
  return (
    <ul className="jobs">
      {props.jobs.map((job) => (
        <JobRow
          key={job.id}
          job={job}
          onRetry={props.onRetry}
          onChanged={props.onChanged}
          testId={`${props.testIdPrefix}-${job.kind}`}
        />
      ))}
    </ul>
  );
}

function JobRow(props: {
  job: DocumentJob;
  onRetry: RetryJob;
  onChanged: () => void;
  testId: string;
}) {
  const [retrying, setRetrying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const view = jobView(props.job);
  const tone: JobTone = retrying ? "waiting" : view.tone;

  async function retry() {
    setRetrying(true);
    setProblem(null);
    const result = await props.onRetry(props.job.id);
    setRetrying(false);
    if (result.kind === "error") {
      setProblem(result.message);
    } else if (result.kind === "not-found") {
      setProblem("This job is no longer in the library. Reload the page.");
    }
    props.onChanged();
  }

  return (
    <li className="job" data-tone={tone}>
      <StatusIcon tone={tone} />
      <div className="job-body">
        <div className="job-line">
          <p>
            {/* The text read sits under the "Text" heading, so its kind is not
                repeated. Later job kinds name themselves. */}
            {props.job.kind !== "text-read" ? (
              <span className="job-kind">{view.kindLabel} </span>
            ) : null}
            <span className="job-label" data-testid={`${props.testId}-status-text`}>
              {retrying ? "Trying again…" : view.label}
            </span>
          </p>
          {view.canRetry ? (
            <button
              type="button"
              className="link-button"
              onClick={retry}
              disabled={retrying}
              aria-busy={retrying}
              data-testid={`${props.testId}-retry-button`}
            >
              {retrying
                ? "Trying again…"
                : props.job.status === "succeeded"
                  ? "Re-extract"
                  : "Try again"}
            </button>
          ) : null}
        </div>
        {view.reason && !retrying ? (
          <p className="job-reason" data-testid={`${props.testId}-reason-text`}>
            {view.reason}
          </p>
        ) : null}
        {view.details.length > 0 && !retrying ? (
          <details className="job-details" data-testid={`${props.testId}-details`}>
            <summary>Show which</summary>
            <ul>
              {view.details.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        ) : null}
        {problem ? (
          <p className="job-reason" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </li>
  );
}

// Decorative: the text next to it always says the state.
export function StatusIcon(props: { tone: JobTone }) {
  return (
    <svg
      className="status-icon"
      data-tone={props.tone}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
    >
      {props.tone === "done" ? (
        <path
          d="M3.5 8.5l3 3 6-7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : props.tone === "waiting" ? (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4.5V8l2.25 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M8 4.25v4.5" stroke="var(--on-problem)" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="8" cy="11.4" r="1" fill="var(--on-problem)" />
        </>
      )}
    </svg>
  );
}

// ---- Shared course page parts (Step 7) ------------------------------------

export type Load<T> =
  | { state: "loading" }
  | { state: "not-found" }
  | { state: "error"; message: string }
  | { state: "ready"; value: T };

// While any job is still waiting, course pages reload on this interval so a
// finished read shows without a page reload. Same as the inbox.
export const POLL_MS = 2000;

// Local reads are fast, so nothing is shown while one runs, and pages appear
// at once (screen rule 21). Only a read slower than this says "Loading…".
export const SLOW_MS = 300;

export const coursesHref = () => "#/courses";
export const courseHref = (courseId: string) =>
  `#/courses/${encodeURIComponent(courseId)}`;
export const filesHref = (courseId: string) => `${courseHref(courseId)}/files`;
export const itemHref = (courseId: string, item: string) =>
  `${courseHref(courseId)}/items/${encodeURIComponent(item)}`;
// `item` is the check page the student came from, so the saved file page can
// lead back to it and point at the quote.
export const documentHref = (courseId: string, documentId: string, item?: string | null) =>
  `${courseHref(courseId)}/documents/${encodeURIComponent(documentId)}${
    item ? `?item=${encodeURIComponent(item)}` : ""
  }`;

// The main area of the frame, with an optional tinted side panel (rule 14).
export function Page(props: {
  children: ReactNode;
  rail?: ReactNode;
  wide?: boolean;
  testId?: string;
}) {
  return (
    <main
      className={props.rail ? "page" : "page single"}
      data-testid={props.testId ?? "courses-screen-region"}
    >
      <div className="main">
        <div className={props.wide ? "main-inner wide" : "main-inner"}>{props.children}</div>
      </div>
      {props.rail ? (
        <aside className="rail" aria-label="More on this page" data-testid="page-rail">
          {props.rail}
        </aside>
      ) : null}
    </main>
  );
}

// Says "Loading…" only once a read has taken longer than SLOW_MS.
export function Loading(props: { label?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="quiet loading" aria-busy="true" data-testid="page-loading">
      {slow ? (props.label ?? "Loading…") : null}
    </p>
  );
}

export function Crumbs(props: { items: ReadonlyArray<{ href: string; label: string }> }) {
  if (props.items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb">
      <ol className="crumbs">
        {props.items.map((item) => (
          <li key={item.href}>
            <a href={item.href} data-testid="course-crumb-link">
              {item.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// Moves focus to a page's heading once it has loaded, so keyboard and screen
// reader users land on it after moving between pages. Not on first page load.
export function useHeadingFocus(focus: boolean, ready: boolean) {
  const heading = useRef<HTMLHeadingElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (!focus || !ready || done.current) return;
    done.current = true;
    heading.current?.focus({ preventScroll: true });
  }, [focus, ready]);
  return heading;
}

export function LoadProblem(props: { message: string; onRetry: () => void; testId: string }) {
  return (
    <div className="notice" role="alert" data-testid={props.testId}>
      <StatusIcon tone="problem" />
      <p>{props.message}</p>
      <button type="button" className="button button-secondary" onClick={props.onRetry}>
        Try again
      </button>
    </div>
  );
}

// Decorative, like StatusIcon. Notices are information, not problems, so the
// icon is muted.
export function InfoIcon() {
  return (
    <svg
      className="status-icon"
      data-tone="done"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 7.25v4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="8" cy="4.9" r="1" fill="currentColor" />
    </svg>
  );
}

// ---- One saved file (screen rule 22) ----------------------------------------

export type DocumentApi = Pick<
  LibraryApi,
  | "listCourses"
  | "readDocument"
  | "readHistory"
  | "readOriginal"
  | "readDocumentPassages"
  | "readConflicts"
  | "retryJob"
  | "editMetadata"
  | "removeDocument"
  | "readMergeCandidates"
  | "mergeDocument"
  | "dismissNotice"
>;

type DocumentPage = {
  course: Course | null;
  // Every course, for the details form. Empty when the list could not be read.
  courses: Course[];
  document: StoredDocument;
  versions: StoredVersion[];
  // The dates this file gives, one per item and date. Empty when the
  // conflicts read failed: the file itself still opens.
  dates: Array<{ item: string; value: string; quote: string }>;
};

type Original =
  | { state: "loading" }
  | { state: "none"; message: string }
  | { state: "ready"; bytes: Uint8Array; view: OriginalView };

// The saved reading copy of a Word or PowerPoint file. The page cannot lay
// out those formats, so it shows the text the library read, in order.
type Reading =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; text: string; note: string | null }
  | { state: "none"; note?: string };

// More pages than any course file holds at the passage limit; a run of
// repeats here would mean the library never advanced, so stop and say so.
const READING_PAGE_LIMIT = 40;
const READING_LIMIT_NOTE = "This reading copy stops after the first part. Download the original to see the rest.";

const VERSION_PREVIEW = 5;

export function CourseDocument(props: {
  api: DocumentApi;
  courseId: string;
  documentId: string;
  // The check page the student came from, if any.
  item?: string | null;
  focusHeading: boolean;
  pollMs?: number;
  today?: string;
}) {
  const { api, courseId, documentId } = props;
  const item = props.item ?? null;
  const pollMs = props.pollMs ?? POLL_MS;
  const [load, setLoad] = useState<Load<DocumentPage>>({ state: "loading" });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [allVersions, setAllVersions] = useState(false);
  const [original, setOriginal] = useState<Original>({ state: "loading" });
  const [reading, setReading] = useState<Reading>({ state: "idle" });
  const [mergeOpen, setMergeOpen] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const mergeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const alive = useRef(true);
  const reloadSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current;
    const [courses, document, history, conflicts] = await Promise.all([
      api.listCourses(),
      api.readDocument(courseId, documentId),
      api.readHistory(courseId, documentId),
      api.readConflicts(courseId),
    ]);
    if (!alive.current || seq !== reloadSeq.current) return;
    // Screen rule 5: a read that is not found shows "Not in this course".
    if (document.kind === "not-found" || history.kind === "not-found") {
      setLoad({ state: "not-found" });
      return;
    }
    if (document.kind !== "ok") {
      setLoad({ state: "error", message: problemText(document) });
      return;
    }
    if (history.kind !== "ok") {
      setLoad({ state: "error", message: problemText(history) });
      return;
    }
    const dates: DocumentPage["dates"] = [];
    if (conflicts.kind === "ok") {
      for (const entry of courseItems(conflicts.value.results)) {
        for (const group of entry.dates) {
          const claim = group.claims.find((each) => each.source.documentId === documentId);
          if (claim) {
            dates.push({ item: entry.key, value: group.value, quote: quoteExcerpt(claim.quote, entry.key) });
          }
        }
      }
      dates.sort((left, right) => (left.value < right.value ? -1 : left.value > right.value ? 1 : 0));
    }
    setLoad({
      state: "ready",
      value: {
        course:
          courses.kind === "ok"
            ? (courses.value.find((course) => course.id === courseId) ?? null)
            : null,
        courses: courses.kind === "ok" ? courses.value : [],
        document: document.value,
        versions: history.value,
        dates,
      },
    });
  }, [api, courseId, documentId]);

  const handleDismissNotice = useCallback(async () => {
    if (dismissing) return;
    setDismissing(true);
    setNoticeError(null);
    const result = await api.dismissNotice(courseId, documentId);
    if (!alive.current) return;
    setDismissing(false);
    if (result.kind === "ok") {
      await reload();
      queueMicrotask(() => heading.current?.focus());
      return;
    }
    setNoticeError(problemText(result));
  }, [api, courseId, dismissing, documentId, reload]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const page = load.state === "ready" ? load.value : null;
  const versions = page ? [...page.versions].reverse() : [];
  const chosen =
    versions.find((version) => version.id === chosenId) ??
    versions.find((version) => version.current) ??
    versions[0] ??
    null;
  const chosenVersionId = chosen?.id ?? null;
  const textReadStatus = chosen?.textStatus
    ?? page?.document.jobs.find((job) => job.kind === "text-read")?.status
    ?? null;
  const waiting = textReadStatus === "pending"
    || (page?.document.jobs.some((job) => job.status === "pending") ?? false);
  useEffect(() => {
    if (!waiting || pollMs <= 0) return;
    const timer = setTimeout(() => void reload(), pollMs);
    return () => clearTimeout(timer);
  }, [waiting, load, reload, pollMs]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, [courseId, documentId]);

  useEffect(() => {
    if (load.state !== "ready") return;
    if (chosenVersionId === null) {
      setOriginal({ state: "none", message: "There is no saved copy of this file." });
      return;
    }
    let live = true;
    setOriginal({ state: "loading" });
    void api.readOriginal(courseId, documentId, chosenVersionId).then((result) => {
      if (!live) return;
      if (result.kind === "ok") {
        setOriginal({ state: "ready", bytes: result.value, view: originalView(result.value) });
      } else if (result.kind === "not-found") {
        setOriginal({ state: "none", message: "This copy is not in the library." });
      } else {
        setOriginal({ state: "none", message: problemText(result) });
      }
    });
    return () => {
      live = false;
    };
  }, [api, courseId, documentId, chosenVersionId, load.state]);

  // Word and PowerPoint originals are shown from their saved reading copy.
  // Every page of passages is read in order until the library says there is
  // none left; a failed read leaves the download path, which always works.
  useEffect(() => {
    const office = original.state === "ready"
      && (original.view.kind === "docx" || original.view.kind === "pptx"
        || original.view.kind === "xlsx");
    if (!office) {
      setReading({ state: "idle" });
      return;
    }
    let live = true;
    setReading({ state: "loading" });
    void (async () => {
      const parts: string[] = [];
      let offset = 0;
      let pinned: string | undefined;
      let reason: string | null = null;
      let truncated = false;
      for (let pageIndex = 0; pageIndex < READING_PAGE_LIMIT; pageIndex += 1) {
        const result = await api.readDocumentPassages(
          courseId,
          documentId,
          offset,
          chosenVersionId ?? undefined,
          pinned,
        );
        if (!live) return;
        if (result.kind !== "ok") {
          // Keep the pages already read and say what stopped the rest, so a
          // later failure does not hide text that did arrive.
          const why = result.kind === "error" ? result.message : "This reading copy is not available.";
          if (parts.length > 0) {
            setReading({ state: "ready", text: parts.join(""), note: why });
          } else {
            setReading({ state: "none", note: why });
          }
          return;
        }
        if (pinned && result.value.textReadId && result.value.textReadId !== pinned) {
          setReading({ state: "none" });
          return;
        }
        pinned = pinned ?? result.value.textReadId ?? undefined;
        reason = reason ?? result.value.reason;
        for (const item of result.value.items) parts.push(item.quote);
        const next = result.value.nextOffset;
        if (next === null || next <= offset) break;
        if (pageIndex === READING_PAGE_LIMIT - 1) truncated = true;
        offset = next;
      }
      const text = parts.join("");
      if (!live) return;
      const note = [reason, truncated ? READING_LIMIT_NOTE : null]
        .filter((part): part is string => part !== null && part !== "")
        .join(" ");
      if (text.trim() === "") {
        setReading(textReadStatus === "pending" ? { state: "loading" } : { state: "none", note });
        return;
      }
      setReading({ state: "ready", text, note: note === "" ? null : note });
    })();
    return () => {
      live = false;
    };
  }, [api, courseId, documentId, original, chosenVersionId, textReadStatus]);

  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");
  const crumbs: Array<{ href: string; label: string }> = [
    { href: coursesHref(), label: "Courses" },
  ];
  if (page?.course) crumbs.push({ href: courseHref(courseId), label: page.course.title });
  if (page?.course && item) crumbs.push({ href: itemHref(courseId, item), label: itemName(item) });

  if (load.state === "loading") {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }

  if (load.state === "not-found") {
    // Nothing about the file, not even whether it exists elsewhere.
    return (
      <Page>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="document-heading">
          Not in this course
        </h1>
      </Page>
    );
  }

  if (load.state === "error") {
    return (
      <Page>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="document-heading">
          Couldn't open this file
        </h1>
        <p className="head-sub">The library did not send it.</p>
        <LoadProblem
          message={load.message}
          onRetry={() => {
            setLoad({ state: "loading" });
            void reload();
          }}
          testId="document-load-problem"
        />
      </Page>
    );
  }

  const { document, dates } = load.value;
  const name = documentName(document);
  const web = webPlace(document.places);
  const site = web ? siteName(web) : null;
  const shownVersions = allVersions ? versions : versions.slice(0, VERSION_PREVIEW);
  const quote = item ? (dates.find((date) => date.item === item)?.quote ?? null) : null;
  const older = chosen !== null && !chosen.current;

  const rail = (
    <>
      <DocumentDetails
        api={api}
        document={document}
        courses={load.value.courses}
        onSaved={reload}
        onMoved={(course) => {
          window.location.hash = course ? documentHref(course.id, documentId) : "#/inbox";
        }}
        removal={
          <RemoveDocument
            api={api}
            documentId={documentId}
            name={name}
            copies={load.value.versions.length}
            revision={document.revision}
            currentVersionId={document.currentVersionId}
            onConflict={reload}
            onRemoved={(removed, confirmedHash) => {
              // Back to the course's files, which say what was removed, unless
              // the student already navigated elsewhere while waiting.
              if (mountedRef.current && window.location.hash === confirmedHash) {
                leaveNote(removedNote(removed));
                window.location.hash = filesHref(courseId);
              }
            }}
            testIdPrefix="document"
          />
        }
      />

      {dates.length > 0 ? (
        <section className="rail-part" aria-labelledby="document-dates-title">
          <h2 className="rail-title" id="document-dates-title">
            Dates in this file
          </h2>
          <ul className="rail-list">
            {dates.map((date) => (
              <li key={`${date.item}:${date.value}`}>
                <a className="rail-row" href={itemHref(courseId, date.item)} data-testid="document-date-link">
                  <span>{itemName(date.item)}</span>
                  <span className="sub">{shortDay(date.value, props.today)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rail-part" aria-labelledby="document-copies-title" data-testid="document-versions-region">
        <h2 className="rail-title" id="document-copies-title">
          Saved copies
        </h2>
        <ul className="copies" id="document-copies">
          {shownVersions.map((version) => {
            const onScreen = version.id === chosen?.id;
            return (
              <li key={version.id}>
                <button
                  type="button"
                  className="copy"
                  aria-current={onScreen}
                  onClick={() => setChosenId(version.id)}
                  data-testid="document-version-button"
                >
                  <span className="copy-mark">{onScreen ? <StatusIcon tone="done" /> : null}</span>
                  <span>{dayLabel(version.firstSaved, todayDay())}</span>
                  <span className="note">{versionNote(version)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {versions.length > VERSION_PREVIEW ? (
          <button
            type="button"
            className="link-button rail-more"
            aria-expanded={allVersions}
            aria-controls="document-copies"
            onClick={() => setAllVersions((open) => !open)}
            data-testid="document-all-versions-button"
          >
            {allVersions ? "Show fewer" : `Show all ${versions.length.toLocaleString("en-US")}`}
          </button>
        ) : null}
      </section>

      <section className="rail-part" aria-labelledby="document-text-title">
        <h2 className="rail-title" id="document-text-title">
          Text
        </h2>
        <JobList
          jobs={document.jobs}
          onRetry={api.retryJob}
          onChanged={() => void reload()}
          testIdPrefix="document-job"
        />
      </section>

      {document.places.length > 1 ? (
        <section className="rail-part" aria-labelledby="document-places-title">
          <h2 className="rail-title" id="document-places-title">
            Saved from
          </h2>
          <ul className="places">
            {document.places.map((place) => (
              <li key={`${place.kind}:${place.label}`} data-testid="document-place-text">
                {place.kind === "web" ? (
                  <a href={place.label} title={place.label} target="_blank" rel="noreferrer noopener">
                    {placeName(place)}
                  </a>
                ) : (
                  place.label
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );

  return (
    <Page rail={rail}>
      <Crumbs items={crumbs} />
      <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="document-heading">
        {name}
      </h1>
      <p className="head-sub" data-testid="document-dates-text">
        <span>{fileSource(document)}</span>
        {older && chosen ? (
          <>
            <span>Saved {dayLabel(chosen.firstSaved, todayDay())}</span>
            <span>Older copy</span>
          </>
        ) : (
          savedDates(document, todayDay()).map((line) => (
            <span key={line.label}>
              {line.label} {line.value}
            </span>
          ))
        )}
      </p>

      <div className="file-actions">
        {web && site ? (
          <a
            className="button button-secondary"
            href={web.label}
            target="_blank"
            rel="noreferrer noopener"
            data-testid="document-open-site-link"
          >
            Open on {site}
          </a>
        ) : null}
        {original.state === "ready" ? (
          <DownloadLink bytes={original.bytes} name={downloadName(name, original.view)} />
        ) : null}
      </div>

      {uniqueNotices(document.notices).map((notice, index) => (
        <NoticeBox
          key={`${notice.kind}-${index}`}
          kind={notice.kind}
          message={notice.message}
          onMerge={
            notice.kind === "same-document-flag"
              ? () => {
                  setNoticeError(null);
                  setMergeOpen(true);
                }
              : undefined
          }
          onDismiss={
            notice.kind === "same-document-flag"
              ? () => {
                  void handleDismissNotice();
                }
              : undefined
          }
          dismissing={dismissing}
          noticeError={notice.kind === "same-document-flag" ? noticeError : null}
          mergeTriggerRef={notice.kind === "same-document-flag" ? mergeTriggerRef : undefined}
        />
      ))}

      {mergeOpen ? (
        <MergeDocumentModal
          api={api}
          courseId={courseId}
          documentId={documentId}
          targetVersionId={document.currentVersionId}
          targetRevision={document.revision}
          targetMetadata={{
            documentTitle: document.documentTitle,
            folder: document.folder,
            authorityNote: document.authorityNote,
          }}
          documentName={name}
          onRefreshTarget={async () => {
            const refreshed = await api.readDocument(courseId, documentId);
            await reload();
            if (refreshed.kind === "ok") {
              return {
                versionId: refreshed.value.currentVersionId,
                revision: refreshed.value.revision,
                metadata: {
                  documentTitle: refreshed.value.documentTitle,
                  folder: refreshed.value.folder,
                  authorityNote: refreshed.value.authorityNote,
                },
              };
            }
            return null;
          }}
          onClose={() => {
            setMergeOpen(false);
            queueMicrotask(() => {
              if (mergeTriggerRef.current?.isConnected) {
                mergeTriggerRef.current.focus();
              } else {
                heading.current?.focus();
              }
            });
          }}
          onMerged={async () => {
            setMergeOpen(false);
            await reload();
            queueMicrotask(() => heading.current?.focus());
          }}
          onDismiss={async () => {
            setMergeOpen(false);
            await handleDismissNotice();
          }}
        />
      ) : null}

      <section aria-labelledby="document-original-title">
        <h2 className="visually-hidden" id="document-original-title">
          {older && chosen ? `Saved copy from ${dayLabel(chosen.firstSaved, todayDay())}` : "Saved copy"}
        </h2>
        <OriginalViewer
          original={original}
          reading={reading}
          name={name}
          quote={older ? null : quote}
        />
      </section>
    </Page>
  );
}

function versionNote(version: StoredVersion): string {
  const base = version.current ? "Current" : "Older copy";
  const saved = dayLabel(version.firstSaved, todayDay());
  const again = dayLabel(version.lastConfirmed, todayDay());
  return again !== "Unknown" && again !== saved ? `${base}, saved again ${again}` : base;
}

function problemText(result: ApiResult<unknown>): string {
  return result.kind === "error" ? result.message : "The library could not read this file.";
}

// Screen rule 9: a same-document notice offers Split, which is not built yet.
function uniqueNotices(
  notices: ReadonlyArray<{ kind: string; message: string }>,
): Array<{ kind: string; message: string }> {
  const seen = new Set<string>();
  const unique: Array<{ kind: string; message: string }> = [];
  for (const notice of notices) {
    const key =
      notice.kind === "same-document-flag" ? notice.kind : `${notice.kind}\0${notice.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(notice);
  }
  return unique;
}

function NoticeBox(props: {
  kind: string;
  message: string;
  onMerge?: () => void;
  onDismiss?: () => void;
  dismissing?: boolean;
  noticeError?: string | null;
  mergeTriggerRef?: { current: HTMLButtonElement | null };
}) {
  const hint = useId();
  return (
    <div className="notice reader-notice" data-testid={`document-notice-${props.kind}`}>
      <div className="notice-body">
        <div className="notice-line">
          <InfoIcon />
          <p>{props.message}</p>
        </div>
        {props.kind === "same-document" ? (
          <div className="notice-actions">
            <button
              type="button"
              className="button button-secondary"
              disabled
              aria-describedby={hint}
              data-testid="document-split-button"
            >
              Split
            </button>
            <span id={hint} className="hint">
              Not available yet
            </span>
          </div>
        ) : null}
        {props.kind === "same-document-flag" ? (
          <div className="notice-actions">
            {props.onMerge ? (
              <button
                ref={props.mergeTriggerRef}
                type="button"
                className="button button-secondary"
                onClick={props.onMerge}
                disabled={props.dismissing}
                data-testid="document-merge-button"
              >
                Merge…
              </button>
            ) : null}
            {props.onDismiss ? (
              <button
                type="button"
                className="link-button"
                onClick={props.onDismiss}
                disabled={props.dismissing}
                data-testid="document-dismiss-notice-button"
              >
                {props.dismissing ? "Dismissing…" : "Dismiss"}
              </button>
            ) : null}
            {props.noticeError ? (
              <span className="hint" role="alert">
                {props.noticeError}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function MergeDocumentModal(props: {
  api: DocumentApi;
  courseId: string;
  documentId: string;
  targetVersionId: string | null;
  targetRevision: number;
  targetMetadata: { documentTitle: string; folder: string; authorityNote: string };
  documentName: string;
  onRefreshTarget: () => Promise<{
    versionId: string | null;
    revision: number;
    metadata: { documentTitle: string; folder: string; authorityNote: string };
  } | null>;
  onClose: () => void;
  onMerged: () => void;
  onDismiss: () => Promise<void>;
}) {
  const {
    api,
    courseId,
    documentId,
    targetVersionId,
    targetRevision,
    targetMetadata,
    documentName,
    onRefreshTarget,
    onClose,
    onMerged,
    onDismiss,
  } = props;
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [reviewedTarget, setReviewedTarget] = useState<{
    versionId: string | null;
    revision: number;
    metadata: { documentTitle: string; folder: string; authorityNote: string };
  }>(() => ({
    versionId: targetVersionId,
    revision: targetRevision,
    metadata: targetMetadata,
  }));
  const [candidates, setCandidates] = useState<MergeCandidate[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [metadataChoices, setMetadataChoices] = useState<{
    title?: "target" | "source";
    folder?: "target" | "source";
    authorityNote?: "target" | "source";
  }>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadCandidates = useCallback(
    async (preferredId?: string, clearIfMissing = false) => {
      setLoadError(null);
      const result = await api.readMergeCandidates(courseId, documentId);
      if (result.kind !== "ok") {
        setCandidates(null);
        setLoadError(
          result.kind === "not-found" ? "Document not found in this course." : problemText(result),
        );
        return false;
      }
      const next = result.value.candidates;
      setCandidates(next);
      if (preferredId && next.some((c) => c.documentId === preferredId)) {
        setSelectedId(preferredId);
      } else if (clearIfMissing) {
        setSelectedId("");
      } else {
        setSelectedId(next[0]?.documentId ?? "");
      }
      return true;
    },
    [api, courseId, documentId],
  );

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const first = card.querySelector<HTMLElement>(
      'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (first ?? card).focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !merging) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab" && cardRef.current) {
        const focusables = cardRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) {
          event.preventDefault();
          cardRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!cardRef.current.contains(active) || active === cardRef.current) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [merging, onClose]);

  const selectedCandidate = candidates?.find((c) => c.documentId === selectedId);
  const titleConflict =
    Boolean(selectedCandidate) &&
    reviewedTarget.metadata.documentTitle.trim() !== "" &&
    selectedCandidate!.documentTitle.trim() !== "" &&
    reviewedTarget.metadata.documentTitle !== selectedCandidate!.documentTitle;
  const folderConflict =
    Boolean(selectedCandidate) &&
    reviewedTarget.metadata.folder.trim() !== "" &&
    selectedCandidate!.folder.trim() !== "" &&
    reviewedTarget.metadata.folder !== selectedCandidate!.folder;
  const noteConflict =
    Boolean(selectedCandidate) &&
    reviewedTarget.metadata.authorityNote.trim() !== "" &&
    selectedCandidate!.authorityNote.trim() !== "" &&
    reviewedTarget.metadata.authorityNote !== selectedCandidate!.authorityNote;
  const unresolvedMetadataConflict =
    (titleConflict && !metadataChoices.title) ||
    (folderConflict && !metadataChoices.folder) ||
    (noteConflict && !metadataChoices.authorityNote);

  async function submitMerge() {
    if (!selectedId || merging || refreshing || loadError || unresolvedMetadataConflict) return;
    setMerging(true);
    setSubmitError(null);
    const result = await api.mergeDocument(
      courseId,
      documentId,
      selectedId,
      reviewedTarget.versionId,
      selectedCandidate?.currentVersionId ?? null,
      reviewedTarget.revision,
      selectedCandidate?.revision ?? 0,
      metadataChoices,
    );
    if (result.kind === "ok") {
      onMerged();
      return;
    }
    setMerging(false);
    if (result.kind === "conflict" || result.kind === "not-found") {
      setSubmitError("One of the files changed while the dialog was open. Review the updated matches.");
      setRefreshing(true);
      const refreshedTarget = await onRefreshTarget();
      if (refreshedTarget) {
        setReviewedTarget(refreshedTarget);
      }
      await loadCandidates(selectedId, true);
      setMetadataChoices({});
      setRefreshing(false);
      return;
    }
    setSubmitError(problemText(result));
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !merging) onClose();
      }}
    >
      <div
        ref={cardRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="merge-document-modal"
      >
        <div className="modal-head">
          <div>
            <h2 id={titleId} className="modal-title">
              Combine matching files
            </h2>
            <p className="modal-sub">
              Moves the selected file’s saved link and versions into{" "}
              <strong>{documentName}</strong> and removes the separate entry.
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={merging}
            aria-label="Close"
          >
            ×
          </button>
        </div>
        {loadError ? (
          <p className="field-error" role="alert">
            {loadError}
          </p>
        ) : candidates === null ? (
          <p className="hint">Finding matching files…</p>
        ) : candidates.length === 0 ? (
          <p className="hint">
            No matching file is left in this course. You can dismiss this warning.
          </p>
        ) : (
          <div className="modal-rows" role="radiogroup" aria-label="Matching files">
            {candidates.map((candidate) => (
              <label
                key={candidate.documentId}
                className="modal-row"
                style={{ alignItems: "flex-start", gap: "10px", cursor: "pointer" }}
              >
                <input
                  type="radio"
                  name="merge-candidate"
                  value={candidate.documentId}
                  checked={selectedId === candidate.documentId}
                  onChange={() => {
                    setSelectedId(candidate.documentId);
                    setMetadataChoices({});
                  }}
                  disabled={merging || refreshing}
                  style={{ marginTop: "4px" }}
                />
                <span style={{ display: "grid", gap: "2px" }}>
                  <strong>{candidate.title}</strong>
                  <span className="hint">
                    {Math.round(candidate.overlap * 100)}% word overlap
                    {candidate.origin ? ` · ${candidate.origin}` : ""}
                  </span>
                  {(candidate.documentTitle || candidate.folder || candidate.tags.length > 0 || candidate.authorityNote) ? (
                    <span className="hint">
                      Empty details here will be filled from this file; tags will be combined.
                    </span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        )}
        {selectedCandidate && (titleConflict || folderConflict || noteConflict) ? (
          <div className="modal-rows" data-testid="merge-metadata-conflicts" style={{ marginTop: "12px" }}>
            <p className="hint">
              <strong>Choose which details to keep:</strong>
            </p>
            {titleConflict ? (
              <div style={{ display: "grid", gap: "4px" }}>
                <span className="hint">Title</span>
                <label style={{ display: "flex", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="merge-title"
                    checked={metadataChoices.title === "target"}
                    onChange={() => setMetadataChoices((prev) => ({ ...prev, title: "target" }))}
                  />
                  <span>Keep “{reviewedTarget.metadata.documentTitle}”</span>
                </label>
                <label style={{ display: "flex", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="merge-title"
                    checked={metadataChoices.title === "source"}
                    onChange={() => setMetadataChoices((prev) => ({ ...prev, title: "source" }))}
                  />
                  <span>Use “{selectedCandidate.documentTitle}”</span>
                </label>
              </div>
            ) : null}
            {folderConflict ? (
              <div style={{ display: "grid", gap: "4px" }}>
                <span className="hint">Folder</span>
                <label style={{ display: "flex", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="merge-folder"
                    checked={metadataChoices.folder === "target"}
                    onChange={() => setMetadataChoices((prev) => ({ ...prev, folder: "target" }))}
                  />
                  <span>Keep “{reviewedTarget.metadata.folder}”</span>
                </label>
                <label style={{ display: "flex", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="merge-folder"
                    checked={metadataChoices.folder === "source"}
                    onChange={() => setMetadataChoices((prev) => ({ ...prev, folder: "source" }))}
                  />
                  <span>Use “{selectedCandidate.folder}”</span>
                </label>
              </div>
            ) : null}
            {noteConflict ? (
              <div style={{ display: "grid", gap: "4px" }}>
                <span className="hint">Note</span>
                <label style={{ display: "flex", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="merge-note"
                    checked={metadataChoices.authorityNote === "target"}
                    onChange={() => setMetadataChoices((prev) => ({ ...prev, authorityNote: "target" }))}
                  />
                  <span>Keep “{reviewedTarget.metadata.authorityNote}”</span>
                </label>
                <label style={{ display: "flex", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="merge-note"
                    checked={metadataChoices.authorityNote === "source"}
                    onChange={() => setMetadataChoices((prev) => ({ ...prev, authorityNote: "source" }))}
                  />
                  <span>Use “{selectedCandidate.authorityNote}”</span>
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
        {submitError ? (
          <p className="field-error" role="alert">
            {submitError}
          </p>
        ) : null}
        <div className="modal-foot">
          <button
            type="button"
            className="button button-secondary"
            onClick={onClose}
            disabled={merging}
          >
            Cancel
          </button>
          {candidates && candidates.length === 0 ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => void onDismiss()}
              data-testid="merge-modal-dismiss-button"
            >
              Dismiss warning
            </button>
          ) : (
            <button
              type="button"
              className="button button-primary"
              onClick={() => void submitMerge()}
              disabled={
                merging ||
                refreshing ||
                Boolean(loadError) ||
                !candidates ||
                candidates.length === 0 ||
                !selectedId ||
                unresolvedMetadataConflict
              }
              data-testid="merge-modal-confirm-button"
            >
              {merging ? "Combining…" : refreshing ? "Refreshing…" : "Combine files"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const MIME: Record<OriginalView["kind"], string> = {
  pdf: "application/pdf",
  html: "text/html",
  text: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  download: "application/octet-stream",
};

const EXTENSION: Partial<Record<OriginalView["kind"], string>> = {
  pdf: ".pdf",
  html: ".html",
  text: ".txt",
  docx: ".docx",
  pptx: ".pptx",
  xlsx: ".xlsx",
};

function downloadName(name: string, view: OriginalView): string {
  const extension = EXTENSION[view.kind];
  if (!extension || /\.[A-Za-z0-9]{1,8}$/.test(name)) return name;
  return name + extension;
}

// A blob: address for bytes, revoked when the bytes change or the page goes.
function useObjectUrl(bytes: Uint8Array | null, type: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [bytes, type]);
  return url;
}

function DownloadLink(props: { bytes: Uint8Array; name: string }) {
  const url = useObjectUrl(props.bytes, "application/octet-stream");
  return (
    <a
      className="button button-secondary"
      href={url ?? undefined}
      download={props.name}
      aria-disabled={url === null}
      data-testid="document-download-link"
    >
      Download
    </a>
  );
}

// Blocks every outside request from a saved web page, so opening it sends
// nothing to the course site. Scripts are already off through `sandbox`.
const HTML_POLICY =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">' +
  '<style>noscript,dialog:not([open]),[hidden]{display:none!important}svg:not([width]):not([height]){max-width:1.5em;max-height:1.5em}</style>';

function OriginalViewer(props: {
  original: Original;
  reading: Reading;
  name: string;
  quote: string | null;
}) {
  const { original } = props;
  const label = `Original of ${props.name}`;
  const pdfBytes = original.state === "ready" && original.view.kind === "pdf" ? original.bytes : null;
  const pdfUrl = useObjectUrl(pdfBytes, MIME.pdf);

  if (original.state === "loading") {
    return (
      <div className="viewer viewer-none" aria-busy="true">
        <p className="muted">Loading the original…</p>
      </div>
    );
  }
  if (original.state === "none") {
    return (
      <ViewerNone title="This file can't be shown here" testId="document-original-none">
        {original.message}
      </ViewerNone>
    );
  }
  const { view, bytes } = original;
  if (view.kind === "pdf") {
    return pdfUrl ? (
      <iframe className="viewer" title={label} src={pdfUrl} data-testid="document-original-pdf" />
    ) : null;
  }
  if (view.kind === "html") {
    // Screen rule 8: an empty sandbox turns scripts, forms, and pop-ups off.
    return (
      <iframe
        className="viewer"
        title={label}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={HTML_POLICY + decodeText(bytes)}
        data-testid="document-original-html"
      />
    );
  }
  if (view.kind === "text") {
    return <TextOriginal text={decodeText(bytes)} label={label} quote={props.quote} />;
  }
  if (view.kind === "docx" || view.kind === "pptx" || view.kind === "xlsx") {
    const type = view.kind === "docx"
      ? "Word document"
      : view.kind === "pptx" ? "PowerPoint slides" : "Excel spreadsheet";
    if (props.reading.state === "loading") {
      return (
        <div className="viewer viewer-none" aria-busy="true">
          <p className="muted">Loading the reading copy…</p>
        </div>
      );
    }
    if (props.reading.state !== "ready") {
      return (
        <ViewerNone title="This file can't be shown here" testId="document-original-office">
          {props.reading.state === "none" && props.reading.note
            ? `This is a ${type}. ${props.reading.note} Download it to open it.`
            : `This is a ${type}. No text could be read from it. Download it to open it.`}
        </ViewerNone>
      );
    }
    return (
      <>
        <p className="muted" data-testid="document-original-office-note">
          Reading copy of the {type.toLowerCase()}. Download the original to see its
          layout.
        </p>
        {props.reading.note ? (
          <p className="muted" data-testid="document-original-office-limit">{props.reading.note}</p>
        ) : null}
        <pre
          className="viewer viewer-text"
          tabIndex={0}
          aria-label={`Reading copy of ${props.name}`}
          data-testid="document-original-office-text"
        >
          {props.reading.text}
        </pre>
      </>
    );
  }
  return (
    <ViewerNone title="This file can't be shown here" testId="document-original-download">
      {view.reason}
    </ViewerNone>
  );
}

// A text original. Opened from a check page, the quote that gives the date
// is set in bold and scrolled into view, so the student finds the words.
function TextOriginal(props: { text: string; label: string; quote: string | null }) {
  const here = useRef<HTMLElement>(null);
  // An excerpt of several sentences is marked from its first sentence.
  const target = props.quote?.split(" … ")[0] ?? null;
  const at = target ? props.text.indexOf(target) : -1;
  useEffect(() => {
    here.current?.scrollIntoView?.({ block: "center" });
  }, [at]);
  return (
    <pre
      className="viewer viewer-text"
      tabIndex={0}
      aria-label={props.label}
      data-testid="document-original-text"
    >
      {at >= 0 && target ? (
        <span>
          {props.text.slice(0, at)}
          <strong ref={here} className="here" data-testid="document-quote-text">
            {target}
          </strong>
          {props.text.slice(at + target.length)}
        </span>
      ) : (
        <span>{props.text}</span>
      )}
    </pre>
  );
}

function ViewerNone(props: { title: string; testId: string; children: ReactNode }) {
  return (
    <div className="viewer viewer-none" data-testid={props.testId}>
      <p className="empty-title">{props.title}</p>
      <p className="muted">{props.children}</p>
    </div>
  );
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}
