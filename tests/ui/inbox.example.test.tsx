// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApiResult,
  DocumentJob,
  FilingResult,
  LibraryJob,
  StoredDocument,
} from "../../src/ui/api.ts";
import { Inbox, type InboxApi } from "../../src/ui/screens/Inbox.tsx";

afterEach(cleanup);

function job(overrides: Partial<DocumentJob> = {}): DocumentJob {
  return {
    id: "job-1",
    kind: "text-read",
    status: "succeeded",
    message: null,
    attempts: 1,
    ...overrides,
  };
}

function inboxDocument(overrides: Partial<StoredDocument> = {}): StoredDocument {
  return {
    id: "doc-1",
    courseId: null,
    title: null,
    documentTitle: "Week 3 reading",
    folder: "",
    tags: ["reading"],
    authorityNote: "",
    revision: 4,
    currentVersionId: "v1",
    firstSaved: "2026-12-01",
    lastConfirmed: null,
    notices: [],
    jobs: [job()],
    ...overrides,
  };
}

function ok<T>(value: T): Promise<ApiResult<T>> {
  return Promise.resolve({ kind: "ok", value });
}

function stubApi(overrides: Partial<InboxApi> = {}): InboxApi {
  return {
    listInbox: vi.fn(() => ok([inboxDocument()])),
    retryJob: vi.fn(() => ok({} as LibraryJob)),
    filingSuggestion: vi.fn(() => ok<FilingResult>({ status: "no-model" })),
    editMetadata: vi.fn(() =>
      ok({
        documentId: "doc-1",
        revision: 5,
        courseId: "info-5940",
        title: "Week 3 reading",
        folder: "",
        tags: ["reading"],
        authorityNote: "",
      }),
    ),
    ...overrides,
  };
}

describe("inbox screen", () => {
  it("lists an unfiled file with both dates and a finished read", async () => {
    render(<Inbox api={stubApi()} />);
    const row = await screen.findByTestId("inbox-item-row");
    expect(within(row).getByRole("heading", { name: "Week 3 reading" })).toBeTruthy();
    expect(row.textContent).toContain("First saved");
    expect(row.textContent).toContain("Dec 1, 2026");
    expect(row.textContent).toContain("Last confirmed");
    expect(row.textContent).toContain("Unknown");
    expect(screen.getByTestId("inbox-job-text-read-status-text").textContent).toBe("Done");
    expect(screen.queryByTestId("inbox-job-text-read-retry-button")).toBeNull();
    expect(screen.getByText("1 file to file")).toBeTruthy();
  });

  it("names an untitled file plainly", async () => {
    const api = stubApi({ listInbox: vi.fn(() => ok([inboxDocument({ documentTitle: " " })])) });
    render(<Inbox api={api} />);
    expect(await screen.findByRole("heading", { name: "Untitled file" })).toBeTruthy();
  });

  it("shows a failed read's reason and retries it", async () => {
    let failed = true;
    const api = stubApi({
      listInbox: vi.fn(() =>
        ok([
          inboxDocument({
            jobs: [
              failed
                ? job({ status: "failed", message: "The reader stopped on page 3.", attempts: 2 })
                : job({ status: "succeeded" }),
            ],
          }),
        ]),
      ),
      retryJob: vi.fn(() => {
        failed = false;
        return ok({} as LibraryJob);
      }),
    });
    render(<Inbox api={api} />);
    expect((await screen.findByTestId("inbox-job-text-read-status-text")).textContent).toBe(
      "Failed",
    );
    expect(screen.getByTestId("inbox-job-text-read-reason-text").textContent).toBe(
      "The reader stopped on page 3.",
    );
    fireEvent.click(screen.getByTestId("inbox-job-text-read-retry-button"));
    expect(api.retryJob).toHaveBeenCalledWith("job-1");
    await waitFor(() =>
      expect(screen.getByTestId("inbox-job-text-read-status-text").textContent).toBe("Done"),
    );
  });

  it("shows an unsupported file with the library's reason and Retry", async () => {
    const api = stubApi({
      listInbox: vi.fn(() =>
        ok([
          inboxDocument({
            jobs: [
              job({
                status: "unsupported",
                message: "This file type cannot be read yet: PNG image.",
              }),
            ],
          }),
        ]),
      ),
    });
    render(<Inbox api={api} />);
    expect((await screen.findByTestId("inbox-job-text-read-status-text")).textContent).toBe(
      "Can't read this file",
    );
    expect(screen.getByTestId("inbox-job-text-read-reason-text").textContent).toBe(
      "This file type cannot be read yet: PNG image.",
    );
    expect(screen.getByTestId("inbox-job-text-read-retry-button")).toBeTruthy();
  });

  it("keeps checking while a read is waiting, then shows it done", async () => {
    let calls = 0;
    const api = stubApi({
      listInbox: vi.fn(() => {
        calls += 1;
        return ok([inboxDocument({ jobs: [job({ status: calls < 2 ? "pending" : "succeeded" })] })]);
      }),
    });
    render(<Inbox api={api} pollMs={10} />);
    expect((await screen.findByTestId("inbox-job-text-read-status-text")).textContent).toBe(
      "Waiting",
    );
    await waitFor(() =>
      expect(screen.getByTestId("inbox-job-text-read-status-text").textContent).toBe("Done"),
    );
    const settled = calls;
    await new Promise((done) => setTimeout(done, 50));
    expect(calls).toBe(settled);
  });

  it("files into a suggested course only when the student presses the button", async () => {
    let filed = false;
    const api = stubApi({
      listInbox: vi.fn(() => ok(filed ? [] : [inboxDocument()])),
      filingSuggestion: vi.fn(() =>
        ok<FilingResult>({
          status: "suggested",
          suggestion: { courseId: "info-5940", title: "INFO 5940", passages: [0], model: "gemma3:4b" },
        }),
      ),
      editMetadata: vi.fn(() => {
        filed = true;
        return ok({
          documentId: "doc-1",
          revision: 5,
          courseId: "info-5940",
          title: "Week 3 reading",
          folder: "",
          tags: ["reading"],
          authorityNote: "",
        });
      }),
    });
    render(<Inbox api={api} />);
    fireEvent.click(await screen.findByTestId("inbox-suggest-button"));
    expect((await screen.findByTestId("inbox-suggestion-text")).textContent).toContain(
      "INFO 5940",
    );
    expect(api.editMetadata).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("inbox-file-button"));
    await waitFor(() => expect(api.editMetadata).toHaveBeenCalledTimes(1));
    expect(api.editMetadata).toHaveBeenCalledWith("doc-1", {
      title: "Week 3 reading",
      folder: "",
      tags: ["reading"],
      authorityNote: "",
      course: { id: "info-5940", title: "INFO 5940" },
      expectedRevision: 4,
    });
    expect(await screen.findByTestId("inbox-empty-region")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Filed Week 3 reading in INFO 5940.");
  });

  it("does not overwrite a newer edit when filing", async () => {
    const api = stubApi({
      filingSuggestion: vi.fn(() =>
        ok<FilingResult>({
          status: "suggested",
          suggestion: { courseId: "info-5940", title: "INFO 5940", passages: [], model: "m" },
        }),
      ),
      editMetadata: vi.fn(() =>
        Promise.resolve<ApiResult<never>>({ kind: "conflict", revision: 5 }),
      ),
    });
    render(<Inbox api={api} />);
    fireEvent.click(await screen.findByTestId("inbox-suggest-button"));
    fireEvent.click(await screen.findByTestId("inbox-file-button"));
    expect((await screen.findByTestId("inbox-filing-problem-text")).textContent).toContain(
      "nothing was filed",
    );
    expect(api.listInbox).toHaveBeenCalledTimes(2);
  });

  it("says to file by hand when no model is running", async () => {
    const api = stubApi();
    render(<Inbox api={api} />);
    fireEvent.click(await screen.findByTestId("inbox-suggest-button"));
    expect((await screen.findByTestId("inbox-suggestion-text")).textContent).toBe(
      "No suggestion: the local model is not running. File this one by hand.",
    );
    expect(screen.queryByTestId("inbox-file-button")).toBeNull();
    expect(api.editMetadata).not.toHaveBeenCalled();
  });

  it("shows the model's error when its answer was rejected", async () => {
    const api = stubApi({
      filingSuggestion: vi.fn(() =>
        ok<FilingResult>({ status: "rejected", error: "unknown course id" }),
      ),
    });
    render(<Inbox api={api} />);
    fireEvent.click(await screen.findByTestId("inbox-suggest-button"));
    expect((await screen.findByTestId("inbox-suggestion-text")).textContent).toContain(
      "unknown course id",
    );
  });

  it("guides the student when the inbox is empty", async () => {
    render(<Inbox api={stubApi({ listInbox: vi.fn(() => ok([])) })} />);
    expect((await screen.findByTestId("inbox-empty-region")).textContent).toContain(
      "Nothing waiting to be filed.",
    );
    expect(screen.getByTestId("inbox-import-link").getAttribute("href")).toBe("#/import");
  });

  it("says when the library is off and lets the student try again", async () => {
    let up = false;
    const api = stubApi({
      listInbox: vi.fn(() =>
        up
          ? ok([inboxDocument()])
          : Promise.resolve<ApiResult<StoredDocument[]>>({
              kind: "error",
              message: "The library is not answering.",
            }),
      ),
    });
    render(<Inbox api={api} />);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The library is not answering.",
    );
    up = true;
    fireEvent.click(screen.getByTestId("inbox-reload-button"));
    expect(await screen.findByTestId("inbox-item-row")).toBeTruthy();
  });
});
