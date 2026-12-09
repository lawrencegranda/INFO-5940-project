// Document screen parts. Step 5 adds the job status list, used by the inbox
// and later by the document details (Step 7). Screen rule 2, US-23.
import { useState } from "react";
import type { ApiResult, DocumentJob, LibraryJob } from "../api.ts";
import { jobView, type JobTone } from "../view.ts";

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
