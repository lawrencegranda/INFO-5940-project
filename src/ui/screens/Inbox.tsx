// Inbox screen (plan Step 5). Lists every saved file not yet filed in a
// course, with its processing status and a filing suggestion from the local
// model. Screen rules 1, 2, 3, and 10; US-09, US-12, US-23.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FilingResult, LibraryApi, StoredDocument } from "../api.ts";
import { savedDates } from "../view.ts";
import { JobList } from "./Document.tsx";

export type InboxApi = Pick<
  LibraryApi,
  "listInbox" | "retryJob" | "filingSuggestion" | "editMetadata"
>;

type Load =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; documents: StoredDocument[] };

// While any job is still waiting, the inbox reloads on this interval so a
// finished read shows without a page reload.
const POLL_MS = 2000;

export function documentName(document: StoredDocument): string {
  const title = document.documentTitle.trim();
  return title === "" ? "Untitled file" : title;
}

export function Inbox(props: { api: InboxApi; pollMs?: number }) {
  const { api } = props;
  const pollMs = props.pollMs ?? POLL_MS;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [announcement, setAnnouncement] = useState("");
  const alive = useRef(true);

  const reload = useCallback(async () => {
    const result = await api.listInbox();
    if (!alive.current) return;
    if (result.kind === "ok") {
      setLoad({ state: "ready", documents: result.value });
    } else {
      setLoad({
        state: "error",
        message:
          result.kind === "error" ? result.message : "The library could not list the inbox.",
      });
    }
  }, [api]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const waiting =
    load.state === "ready" &&
    load.documents.some((document) => document.jobs.some((job) => job.status === "pending"));

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => void reload(), pollMs);
    return () => clearTimeout(timer);
  }, [waiting, load, reload, pollMs]);

  return (
    <section className="inbox" aria-labelledby="inbox-intro">
      <p id="inbox-intro" className="screen-lede">
        Files you saved without a course wait here. They are not searched or used in answers
        until you file them.
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
      {load.state === "loading" ? (
        <p className="screen-note" aria-busy="true">
          Loading the inbox…
        </p>
      ) : null}
      {load.state === "error" ? (
        <div className="callout" role="alert">
          <p>{load.message}</p>
          <button
            type="button"
            className="button"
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
      {load.state === "ready" && load.documents.length === 0 ? (
        <div className="empty" data-testid="inbox-empty-region">
          <p className="empty-title">Nothing waiting to be filed.</p>
          <p className="screen-note">
            Files you import or save without choosing a course will land here.
          </p>
          <a className="button" href="#/import" data-testid="inbox-import-link">
            Import files
          </a>
        </div>
      ) : null}
      {load.state === "ready" && load.documents.length > 0 ? (
        <>
          <p className="screen-count">
            {load.documents.length === 1
              ? "1 file to file"
              : `${load.documents.length} files to file`}
          </p>
          <ol className="ledger" data-testid="inbox-list-region">
            {load.documents.map((document) => (
              <InboxItem
                key={document.id}
                document={document}
                api={api}
                onChanged={reload}
                announce={setAnnouncement}
              />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}

function InboxItem(props: {
  document: StoredDocument;
  api: InboxApi;
  onChanged: () => Promise<void>;
  announce: (text: string) => void;
}) {
  const { document } = props;
  const name = documentName(document);
  const headingId = `inbox-item-${document.id}`;
  return (
    <li
      className="ledger-item"
      aria-labelledby={headingId}
      data-testid="inbox-item-row"
      data-document-id={document.id}
    >
      <div className="ledger-head">
        <h2 id={headingId} className="ledger-title">
          {name}
        </h2>
        <dl className="dates">
          {savedDates(document).map((line) => (
            <div key={line.label} className="dates-pair">
              <dt>{line.label}</dt>
              <dd>{line.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <JobList
        jobs={document.jobs}
        onRetry={props.api.retryJob}
        onChanged={() => void props.onChanged()}
        testIdPrefix="inbox-job"
      />
      <Filing
        document={document}
        name={name}
        api={props.api}
        onChanged={props.onChanged}
        announce={props.announce}
      />
    </li>
  );
}

type FilingState =
  | { state: "idle" }
  | { state: "asking" }
  | { state: "answered"; result: FilingResult }
  | { state: "filing"; result: FilingResult & { status: "suggested" } }
  | { state: "problem"; message: string };

function Filing(props: {
  document: StoredDocument;
  name: string;
  api: InboxApi;
  onChanged: () => Promise<void>;
  announce: (text: string) => void;
}) {
  const { document, api } = props;
  const [filing, setFiling] = useState<FilingState>({ state: "idle" });

  async function ask() {
    setFiling({ state: "asking" });
    const result = await api.filingSuggestion(document.id);
    if (result.kind === "ok") {
      setFiling({ state: "answered", result: result.value });
    } else if (result.kind === "not-found") {
      setFiling({ state: "problem", message: "This file is no longer in the inbox." });
      await props.onChanged();
    } else {
      setFiling({
        state: "problem",
        message: result.kind === "error" ? result.message : "The suggestion could not be read.",
      });
    }
  }

  async function file(result: FilingResult & { status: "suggested" }) {
    setFiling({ state: "filing", result });
    const course = { id: result.suggestion.courseId, title: result.suggestion.title };
    const saved = await api.editMetadata(document.id, {
      title: document.documentTitle,
      folder: "",
      tags: document.tags,
      authorityNote: document.authorityNote,
      course,
      expectedRevision: document.revision,
    });
    if (saved.kind === "ok") {
      props.announce(`Filed ${props.name} in ${course.title}.`);
      await props.onChanged();
      return;
    }
    if (saved.kind === "conflict") {
      // Screen rule 4: never overwrite a newer edit. Reload and say so.
      setFiling({
        state: "problem",
        message:
          "This file was changed since the inbox loaded, so nothing was filed. The inbox now shows the latest version. Ask for a suggestion again.",
      });
      await props.onChanged();
      return;
    }
    setFiling({
      state: "problem",
      message:
        saved.kind === "not-found"
          ? "This file is no longer in the inbox."
          : saved.message,
    });
    if (saved.kind === "not-found") await props.onChanged();
  }

  return (
    <div className="filing" aria-live="polite">
      {filing.state === "idle" ? (
        <div className="filing-row">
          <button
            type="button"
            className="button button-quiet"
            onClick={ask}
            data-testid="inbox-suggest-button"
          >
            Suggest a course
          </button>
          <span className="screen-note">Uses the local model on this computer. Takes a few seconds.</span>
        </div>
      ) : null}
      {filing.state === "asking" ? (
        <p className="screen-note" aria-busy="true">
          Asking the local model which of your courses fits…
        </p>
      ) : null}
      {filing.state === "answered" || filing.state === "filing" ? (
        <Suggestion
          result={filing.result}
          busy={filing.state === "filing"}
          onFile={file}
        />
      ) : null}
      {filing.state === "problem" ? (
        <p className="filing-problem" data-testid="inbox-filing-problem-text">
          {filing.message}
        </p>
      ) : null}
    </div>
  );
}

function Suggestion(props: {
  result: FilingResult;
  busy: boolean;
  onFile: (result: FilingResult & { status: "suggested" }) => void;
}) {
  const { result } = props;
  if (result.status === "suggested") {
    return (
      <div className="filing-row">
        <p className="filing-suggested" data-testid="inbox-suggestion-text">
          <span className="filing-label">Suggested course</span>
          <strong>{result.suggestion.title}</strong>
        </p>
        <button
          type="button"
          className="button"
          onClick={() => props.onFile(result)}
          disabled={props.busy}
          aria-busy={props.busy}
          data-testid="inbox-file-button"
        >
          {props.busy ? "Filing…" : "File in this course"}
        </button>
        <span className="screen-note">Nothing is filed until you press the button.</span>
      </div>
    );
  }
  return (
    <p className="filing-none" data-testid="inbox-suggestion-text">
      {noSuggestionText(result)}
    </p>
  );
}

export function noSuggestionText(result: Exclude<FilingResult, { status: "suggested" }>): string {
  switch (result.status) {
    case "no-model":
      return "No suggestion: the local model is not running. File this one by hand.";
    case "no-match":
      return "No suggestion: none of your courses fits this file. File it by hand.";
    case "nothing-to-suggest":
      return `No suggestion: ${result.reason}`;
    case "rejected":
      return `No suggestion: the model's answer could not be used (${result.error}). File this one by hand.`;
  }
}
