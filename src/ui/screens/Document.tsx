// Document screen parts. Step 5 adds the job status list, used by the inbox.
// Step 7 adds one document inside a course: its original, its versions, its
// notices, and its jobs. Screen rules 2, 3, 5, 8, and 9; US-07, US-12, US-23.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type {
  ApiResult,
  Course,
  DocumentJob,
  LibraryApi,
  LibraryJob,
  StoredDocument,
  StoredVersion,
} from "../api.ts";
import {
  dayLabel,
  documentName,
  jobView,
  originalView,
  placeName,
  savedDates,
  type JobTone,
  type OriginalView,
} from "../view.ts";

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
              {retrying ? "Trying again…" : "Try again"}
            </button>
          ) : null}
        </div>
        {view.reason && !retrying ? (
          <p className="job-reason" data-testid={`${props.testId}-reason-text`}>
            {view.reason}
          </p>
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

export const coursesHref = () => "#/courses";
export const courseHref = (courseId: string) =>
  `#/courses/${encodeURIComponent(courseId)}`;
export const documentHref = (courseId: string, documentId: string) =>
  `${courseHref(courseId)}/documents/${encodeURIComponent(documentId)}`;

export function Crumbs(props: { items: ReadonlyArray<{ href: string; label: string }> }) {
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
    heading.current?.focus();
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
function InfoIcon() {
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

// ---- One document in a course ---------------------------------------------

export type DocumentApi = Pick<
  LibraryApi,
  "listCourses" | "readDocument" | "readHistory" | "readOriginal" | "retryJob"
>;

type DocumentPage = {
  course: Course | null;
  document: StoredDocument;
  versions: StoredVersion[];
};

type Original =
  | { state: "loading" }
  | { state: "none"; message: string }
  | { state: "ready"; bytes: Uint8Array; view: OriginalView };

const VERSION_PREVIEW = 5;

export function CourseDocument(props: {
  api: DocumentApi;
  courseId: string;
  documentId: string;
  focusHeading: boolean;
  pollMs?: number;
}) {
  const { api, courseId, documentId } = props;
  const pollMs = props.pollMs ?? POLL_MS;
  const [load, setLoad] = useState<Load<DocumentPage>>({ state: "loading" });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [allVersions, setAllVersions] = useState(false);
  const [original, setOriginal] = useState<Original>({ state: "loading" });
  const alive = useRef(true);

  const reload = useCallback(async () => {
    const [courses, document, history] = await Promise.all([
      api.listCourses(),
      api.readDocument(courseId, documentId),
      api.readHistory(courseId, documentId),
    ]);
    if (!alive.current) return;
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
    setLoad({
      state: "ready",
      value: {
        course:
          courses.kind === "ok"
            ? (courses.value.find((course) => course.id === courseId) ?? null)
            : null,
        document: document.value,
        versions: history.value,
      },
    });
  }, [api, courseId, documentId]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const page = load.state === "ready" ? load.value : null;
  const waiting = page?.document.jobs.some((job) => job.status === "pending") ?? false;
  useEffect(() => {
    if (!waiting || pollMs <= 0) return;
    const timer = setTimeout(() => void reload(), pollMs);
    return () => clearTimeout(timer);
  }, [waiting, load, reload, pollMs]);

  // Newest first. The current version is the default.
  const versions = page ? [...page.versions].reverse() : [];
  const chosen =
    versions.find((version) => version.id === chosenId) ??
    versions.find((version) => version.current) ??
    versions[0] ??
    null;
  const chosenVersionId = chosen?.id ?? null;

  useEffect(() => {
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
  }, [api, courseId, documentId, chosenVersionId]);

  const heading = useHeadingFocus(props.focusHeading, load.state !== "loading");
  const crumbs: Array<{ href: string; label: string }> = [
    { href: coursesHref(), label: "Courses" },
  ];
  if (page?.course) crumbs.push({ href: courseHref(courseId), label: page.course.title });

  if (load.state === "loading") {
    return (
      <>
        <Crumbs items={crumbs} />
        <p className="muted" aria-busy="true">
          Loading the file…
        </p>
      </>
    );
  }

  if (load.state === "not-found") {
    // Nothing about the file, not even whether it exists elsewhere.
    return (
      <>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="document-heading">
          Not in this course
        </h1>
      </>
    );
  }

  if (load.state === "error") {
    return (
      <>
        <Crumbs items={crumbs} />
        <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="document-heading">
          Couldn't open this file
        </h1>
        <p className="page-sub">The library did not send it.</p>
        <LoadProblem
          message={load.message}
          onRetry={() => {
            setLoad({ state: "loading" });
            void reload();
          }}
          testId="document-load-problem"
        />
      </>
    );
  }

  const { document } = load.value;
  const name = documentName(document);
  const shownVersions = allVersions ? versions : versions.slice(0, VERSION_PREVIEW);

  return (
    <>
      <Crumbs items={crumbs} />
      <h1 ref={heading} className="page-title" tabIndex={-1} data-testid="document-heading">
        {name}
      </h1>
      <p className="page-sub" data-testid="document-dates-text">
        {savedDates(document).map((line) => (
          <span key={line.label}>
            {line.label} {line.value}
          </span>
        ))}
      </p>

      {document.notices.map((notice, index) => (
        <NoticeBox key={`${notice.kind}-${index}`} kind={notice.kind} message={notice.message} />
      ))}

      <div className="reader">
        <section aria-labelledby="document-original-title">
          <div className="viewer-head">
            <h2 className="viewer-title" id="document-original-title">
              {chosen && !chosen.current
                ? `Original from ${dayLabel(chosen.firstSaved)}`
                : "Original"}
            </h2>
          </div>
          <OriginalViewer original={original} name={name} />
        </section>

        <aside className="split-detail" aria-label="About this file">
          <section className="detail-section">
            <h2 className="section-title">Text</h2>
            <JobList
              jobs={document.jobs}
              onRetry={api.retryJob}
              onChanged={() => void reload()}
              testIdPrefix="document-job"
            />
          </section>

          {versions.length > 1 ? (
            <section className="detail-section" data-testid="document-versions-region">
              <h2 className="section-title">
                Versions <span className="count">{versions.length.toLocaleString("en-US")}</span>
              </h2>
              <ul className="rows">
                {shownVersions.map((version) => (
                  <li key={version.id}>
                    <button
                      type="button"
                      className="row"
                      aria-current={version.id === chosen?.id}
                      onClick={() => setChosenId(version.id)}
                      data-testid="document-version-button"
                    >
                      <span className="row-name">{dayLabel(version.firstSaved)}</span>
                      <span className="row-meta">{versionNote(version)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {versions.length > shownVersions.length ? (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setAllVersions(true)}
                  data-testid="document-all-versions-button"
                >
                  Show all {versions.length.toLocaleString("en-US")}
                </button>
              ) : null}
            </section>
          ) : null}

          {document.places.length > 0 ? (
            <section className="detail-section">
              <h2 className="section-title">Saved from</h2>
              <ul className="places">
                {document.places.map((place) => (
                  <li key={`${place.kind}:${place.label}`} data-testid="document-place-text">
                    {place.kind === "web" ? (
                      <a href={place.label} target="_blank" rel="noreferrer noopener">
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

          {original.state === "ready" ? (
            <section className="detail-section">
              <DownloadLink bytes={original.bytes} name={downloadName(name, original.view)} />
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}

function versionNote(version: StoredVersion): string {
  const base = version.current ? "Current" : "Older copy";
  const saved = dayLabel(version.firstSaved);
  const again = dayLabel(version.lastConfirmed);
  return again !== "Unknown" && again !== saved ? `${base}, saved again ${again}` : base;
}

function problemText(result: ApiResult<unknown>): string {
  return result.kind === "error" ? result.message : "The library could not read this file.";
}

// Screen rule 9: a same-document notice offers Split, which is not built yet.
function NoticeBox(props: { kind: string; message: string }) {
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
      </div>
    </div>
  );
}

const MIME: Record<OriginalView["kind"], string> = {
  pdf: "application/pdf",
  html: "text/html",
  text: "text/plain",
  download: "application/octet-stream",
};

const EXTENSION: Partial<Record<OriginalView["kind"], string>> = {
  pdf: ".pdf",
  html: ".html",
  text: ".txt",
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
      Download original
    </a>
  );
}

// Blocks every outside request from a saved web page, so opening it sends
// nothing to the course site. Scripts are already off through `sandbox`.
const HTML_POLICY =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">';

function OriginalViewer(props: { original: Original; name: string }) {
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
    return (
      <pre
        className="viewer viewer-text"
        tabIndex={0}
        aria-label={label}
        data-testid="document-original-text"
      >
        <span>{decodeText(bytes)}</span>
      </pre>
    );
  }
  return (
    <ViewerNone title="This file can't be shown here" testId="document-original-download">
      {view.reason}
    </ViewerNone>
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
