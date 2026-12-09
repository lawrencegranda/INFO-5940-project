// Document screen parts. Step 5 adds the job status list, used by the inbox
// and later by the document details (Step 7). Screen rule 2, US-23.
import { useState } from "react";
import type { ApiResult, DocumentJob, LibraryJob } from "../api.ts";
import { jobView } from "../view.ts";

export type RetryJob = (jobId: string) => Promise<ApiResult<LibraryJob>>;

export function JobList(props: {
  jobs: readonly DocumentJob[];
  onRetry: RetryJob;
  // Called after a retry so the owner can reload the document.
  onChanged: () => void;
  testIdPrefix: string;
}) {
  if (props.jobs.length === 0) {
    return <p className="jobs-none">No processing has started for this file.</p>;
  }
  return (
    <ul className="jobs" aria-label="Processing">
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
    <li className="job" data-tone={retrying ? "waiting" : view.tone}>
      <span className="job-mark" aria-hidden="true" />
      <span className="job-kind">{view.kindLabel}</span>
      <span className="job-label" data-testid={`${props.testId}-status-text`}>
        {retrying ? "Retrying…" : view.label}
      </span>
      {view.reason && !retrying ? (
        <span className="job-reason" data-testid={`${props.testId}-reason-text`}>
          {view.reason}
        </span>
      ) : null}
      {view.canRetry ? (
        <button
          type="button"
          className="button button-quiet"
          onClick={retry}
          disabled={retrying}
          aria-busy={retrying}
          data-testid={`${props.testId}-retry-button`}
        >
          {retrying ? "Retrying…" : "Retry"}
        </button>
      ) : null}
      {problem ? (
        <span className="job-reason" role="alert">
          {problem}
        </span>
      ) : null}
    </li>
  );
}
