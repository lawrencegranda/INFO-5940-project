// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApiResult,
  Course,
  DocumentJob,
  FilingResult,
  LibraryJob,
  LibraryApi,
  StoredDocument,
} from "../../src/ui/api.ts";
import { App } from "../../src/ui/App.tsx";
import { createImportQueue } from "../../src/ui/import-queue.ts";
import { createImportMemory, memoryStore } from "../../src/ui/import-memory.ts";
import { Inbox, type InboxApi } from "../../src/ui/screens/Inbox.tsx";

// Dates this year are shown without the year (Step 12f), so the tests fix
// "today" to the fixtures' year. Only Date is faked; timers stay real.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T12:00:00") });
});
afterEach(() => {
  vi.useRealTimers();
});
afterEach(cleanup);

const INFO = { id: "info-5940", title: "INFO 5940" };
const CS = { id: "cs-4780", title: "CS 4780" };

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

const suggested = (course: Course): FilingResult => ({
  status: "suggested",
  suggestion: { courseId: course.id, title: course.title, passages: [0], model: "gemma3:4b" },
});

function stubApi(overrides: Partial<InboxApi> = {}): InboxApi {
  return {
    listInbox: vi.fn(() => ok([inboxDocument()])),
    listCourses: vi.fn(() => ok<Course[]>([CS, INFO])),
    retryJob: vi.fn(() => ok({} as LibraryJob)),
    filingSuggestion: vi.fn(() => ok<FilingResult>({ status: "no-model" })),
    editMetadata: vi.fn(() =>
      ok({
        documentId: "doc-1",
        revision: 5,
        courseId: INFO.id,
        title: "Week 3 reading",
        folder: "",
        tags: ["reading"],
        authorityNote: "",
      }),
    ),
    ...overrides,
  };
}

const select = () => screen.getByTestId("inbox-course-select") as HTMLSelectElement;
const addButton = () => screen.getByTestId("inbox-add-button") as HTMLButtonElement;

describe("inbox list and details", () => {
  it("lists a file and shows its details, saved date, and readable text", async () => {
    render(<Inbox api={stubApi()} />);
    const row = await screen.findByTestId("inbox-item-row");
    expect(row.textContent).toContain("Week 3 reading");
    expect(row.textContent).toContain("Saved Dec 1");
    const detail = screen.getByTestId("inbox-detail-region");
    expect(within(detail).getByRole("heading", { name: "Week 3 reading" })).toBeTruthy();
    expect(detail.textContent).toContain("Saved Dec 1");
    expect(detail.textContent).not.toContain("Saved again");
    expect(screen.getByTestId("inbox-job-text-read-status-text").textContent).toBe(
      "Ready to search",
    );
    // A finished read can be run again: course facts come from it.
    expect(screen.getByTestId("inbox-job-text-read-retry-button").textContent).toBe("Re-extract");
    expect(screen.getByText("1 file")).toBeTruthy();
  });

  it("shows when the same copy was saved again on a later day", async () => {
    const api = stubApi({
      listInbox: vi.fn(() => ok([inboxDocument({ lastConfirmed: "2026-12-05" })])),
    });
    render(<Inbox api={api} />);
    const detail = await screen.findByTestId("inbox-detail-region");
    expect(detail.textContent).toContain("Saved again Dec 5");
  });

  it("puts unreadable files first and lets the student pick another file", async () => {
    const api = stubApi({
      listInbox: vi.fn(() =>
        ok([
          inboxDocument({ id: "ready", documentTitle: "Syllabus" }),
          inboxDocument({
            id: "broken",
            documentTitle: "Whiteboard photo",
            jobs: [job({ id: "job-2", status: "unsupported", message: "PNG image." })],
          }),
          inboxDocument({
            id: "reading",
            documentTitle: "Notes",
            jobs: [job({ id: "job-3", status: "pending" })],
          }),
        ]),
      ),
    });
    render(<Inbox api={api} pollMs={60_000} />);
    await screen.findAllByTestId("inbox-item-row");
    const rows = screen.getAllByTestId("inbox-item-row");
    expect(rows.map((row) => row.getAttribute("data-document-id"))).toEqual([
      "broken",
      "reading",
      "ready",
    ]);
    expect(screen.getByRole("heading", { name: /Couldn't read/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Ready to add/ })).toBeTruthy();
    expect(screen.getByText("3 files · 1 couldn't be read")).toBeTruthy();

    const detail = screen.getByTestId("inbox-detail-region");
    expect(within(detail).getByRole("heading", { name: "Whiteboard photo" })).toBeTruthy();

    fireEvent.click(within(rows[2]).getByTestId("inbox-item-button"));
    expect(within(detail).getByRole("heading", { name: "Syllabus" })).toBeTruthy();
    expect(within(rows[2]).getByTestId("inbox-item-button").getAttribute("aria-current")).toBe(
      "true",
    );

    // Up and Down move through the list.
    fireEvent.keyDown(within(rows[2]).getByTestId("inbox-item-button"), { key: "ArrowUp" });
    expect(within(detail).getByRole("heading", { name: "Notes" })).toBeTruthy();
  });

  it("names an untitled file plainly", async () => {
    const api = stubApi({ listInbox: vi.fn(() => ok([inboxDocument({ documentTitle: " " })])) });
    render(<Inbox api={api} />);
    const detail = await screen.findByTestId("inbox-detail-region");
    expect(within(detail).getByRole("heading", { name: "Untitled file" })).toBeTruthy();
  });
});

describe("inbox text status", () => {
  it("shows why a file couldn't be read and tries again", async () => {
    let failed = true;
    const api = stubApi({
      listInbox: vi.fn(() =>
        ok([
          inboxDocument({
            jobs: [
              failed
                ? job({ status: "failed", message: "Reading stopped at page 3.", attempts: 2 })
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
      "Couldn't read",
    );
    expect(screen.getByTestId("inbox-job-text-read-reason-text").textContent).toBe(
      "Reading stopped at page 3.",
    );
    const retry = screen.getByTestId("inbox-job-text-read-retry-button");
    expect(retry.textContent).toBe("Try again");
    fireEvent.click(retry);
    expect(api.retryJob).toHaveBeenCalledWith("job-1");
    await waitFor(() =>
      expect(screen.getByTestId("inbox-job-text-read-status-text").textContent).toBe(
        "Ready to search",
      ),
    );
  });

  it("says no text was found in a file type that can't be read", async () => {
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
      "No text found",
    );
    expect(screen.getByTestId("inbox-job-text-read-reason-text").textContent).toBe(
      "This file type cannot be read yet: PNG image.",
    );
    expect(screen.getByTestId("inbox-job-text-read-retry-button")).toBeTruthy();
  });

  it("keeps checking while a file is being read, then stops", async () => {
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
      expect(screen.getByTestId("inbox-job-text-read-status-text").textContent).toBe(
        "Ready to search",
      ),
    );
    await waitFor(() => expect(calls).toBeGreaterThan(2));
  });

  it("keeps asking while a job stays pending", async () => {
    let calls = 0;
    const api = stubApi({
      listInbox: vi.fn(() => {
        calls += 1;
        return ok([inboxDocument({ jobs: [job({ status: "pending" })] })]);
      }),
    });
    render(<Inbox api={api} pollMs={10} />);
    expect((await screen.findByTestId("inbox-job-text-read-status-text")).textContent).toBe(
      "Waiting",
    );
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(3));
  });

  it("leaves the loading state when Try again sees the same inbox", async () => {
    let fail = false;
    const api = stubApi({
      listInbox: vi.fn(() => {
        if (fail) {
          return Promise.resolve({ kind: "error" as const, message: "The library is not answering." });
        }
        return ok([inboxDocument()]);
      }),
    });
    render(<Inbox api={api} pollMs={15} />);
    await screen.findByTestId("inbox-list-region");
    fail = true;
    expect(await screen.findByText("The library is not answering.")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByTestId("inbox-reload-button"));
    expect(await screen.findByTestId("inbox-list-region")).toBeTruthy();
  });

  it("does not idle-reload when pollMs is zero", async () => {
    let calls = 0;
    const api = stubApi({
      listInbox: vi.fn(() => {
        calls += 1;
        return ok([inboxDocument()]);
      }),
    });
    render(<Inbox api={api} pollMs={0} />);
    await screen.findByTestId("inbox-list-region");
    const settled = calls;
    await new Promise((done) => setTimeout(done, 80));
    expect(calls).toBe(settled);
  });
});

describe("inbox course choice", () => {
  it("preselects the model's suggestion and adds only when the student presses the button", async () => {
    let added = false;
    const api = stubApi({
      listInbox: vi.fn(() => ok(added ? [] : [inboxDocument()])),
      filingSuggestion: vi.fn(() => ok(suggested(INFO))),
      editMetadata: vi.fn(() => {
        added = true;
        return ok({
          documentId: "doc-1",
          revision: 5,
          courseId: INFO.id,
          title: "Week 3 reading",
          folder: "",
          tags: ["reading"],
          authorityNote: "",
        });
      }),
    });
    render(<Inbox api={api} />);
    await waitFor(() => expect(select().value).toBe(INFO.id));
    expect(screen.getByTestId("inbox-suggestion-text").textContent).toBe(
      "Suggested by the model on this computer.",
    );
    expect(addButton().textContent).toBe("Add to INFO 5940");
    expect(api.editMetadata).not.toHaveBeenCalled();

    fireEvent.click(addButton());
    await waitFor(() => expect(api.editMetadata).toHaveBeenCalledTimes(1));
    expect(api.editMetadata).toHaveBeenCalledWith("doc-1", {
      title: "Week 3 reading",
      folder: "",
      tags: ["reading"],
      authorityNote: "",
      course: INFO,
      expectedRevision: 4,
    });
    expect(await screen.findByTestId("inbox-empty-region")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Added Week 3 reading to INFO 5940.");
  });

  it("lets the student choose a different course than the suggestion", async () => {
    const api = stubApi({ filingSuggestion: vi.fn(() => ok(suggested(INFO))) });
    render(<Inbox api={api} />);
    await waitFor(() => expect(select().value).toBe(INFO.id));
    fireEvent.change(select(), { target: { value: CS.id } });
    expect(screen.getByTestId("inbox-suggestion-text").textContent).toBe(
      "The model suggested INFO 5940.",
    );
    fireEvent.click(addButton());
    await waitFor(() =>
      expect(api.editMetadata).toHaveBeenCalledWith("doc-1", expect.objectContaining({ course: CS })),
    );
  });

  it("creates a new course from the name the student types", async () => {
    const api = stubApi();
    render(<Inbox api={api} />);
    await screen.findByTestId("inbox-course-select");
    fireEvent.change(select(), { target: { value: "__new__" } });
    expect(addButton().disabled).toBe(true);
    fireEvent.change(screen.getByTestId("inbox-new-course-input"), {
      target: { value: "  CS 4780 " },
    });
    // "cs-4780" is taken by the existing course with that id, so the new one
    // gets its own id.
    expect(addButton().textContent).toBe("Add to CS 4780");
    fireEvent.click(addButton());
    await waitFor(() =>
      expect(api.editMetadata).toHaveBeenCalledWith(
        "doc-1",
        expect.objectContaining({ course: { id: "cs-4780-2", title: "CS 4780" } }),
      ),
    );
  });

  it("starts with a new course when the student has none, and does not ask the model", async () => {
    const api = stubApi({ listCourses: vi.fn(() => ok<Course[]>([])) });
    render(<Inbox api={api} />);
    await screen.findByTestId("inbox-course-select");
    expect(select().value).toBe("__new__");
    expect(screen.getByTestId("inbox-suggestion-text").textContent).toBe(
      "You have no courses yet. Name one to start.",
    );
    expect(api.filingSuggestion).not.toHaveBeenCalled();
  });

  it("leaves the choice to the student when no model is running", async () => {
    const api = stubApi();
    render(<Inbox api={api} />);
    await waitFor(() =>
      expect(screen.getByTestId("inbox-suggestion-text").textContent).toBe(
        "No suggestion. The model on this computer isn't running.",
      ),
    );
    expect(select().value).toBe("");
    expect(addButton().disabled).toBe(true);
    expect(api.editMetadata).not.toHaveBeenCalled();
  });

  it("shows the model's error when its answer was rejected", async () => {
    const api = stubApi({
      filingSuggestion: vi.fn(() =>
        ok<FilingResult>({ status: "rejected", error: "unknown course id" }),
      ),
    });
    render(<Inbox api={api} />);
    await waitFor(() =>
      expect(screen.getByTestId("inbox-suggestion-text").textContent).toContain(
        "unknown course id",
      ),
    );
  });

  it("asks the model once per file while the student moves around", async () => {
    const api = stubApi({
      listInbox: vi.fn(() =>
        ok([
          inboxDocument({ id: "a", documentTitle: "A" }),
          inboxDocument({ id: "b", documentTitle: "B" }),
        ]),
      ),
    });
    render(<Inbox api={api} />);
    const rows = await screen.findAllByTestId("inbox-item-button");
    fireEvent.click(rows[1]);
    fireEvent.click(rows[0]);
    fireEvent.click(rows[1]);
    await waitFor(() => expect(api.filingSuggestion).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.filingSuggestion).mock.calls.map((call) => call[0])).toEqual(["a", "b"]);
  });

  it("does not overwrite a newer edit", async () => {
    const api = stubApi({
      filingSuggestion: vi.fn(() => ok(suggested(INFO))),
      editMetadata: vi.fn(() =>
        Promise.resolve<ApiResult<never>>({ kind: "conflict", revision: 5 }),
      ),
    });
    render(<Inbox api={api} />);
    await waitFor(() => expect(select().value).toBe(INFO.id));
    fireEvent.click(addButton());
    expect((await screen.findByTestId("inbox-filing-problem-text")).textContent).toContain(
      "it wasn't added",
    );
    expect(api.listInbox).toHaveBeenCalledTimes(2);
  });

  it("selects the next file after one is added", async () => {
    let remaining = ["a", "b", "c"];
    const api = stubApi({
      listInbox: vi.fn(() =>
        ok(remaining.map((id) => inboxDocument({ id, documentTitle: id.toUpperCase() }))),
      ),
      editMetadata: vi.fn((documentId: string) => {
        remaining = remaining.filter((id) => id !== documentId);
        return ok({
          documentId,
          revision: 5,
          courseId: INFO.id,
          title: "",
          folder: "",
          tags: [],
          authorityNote: "",
        });
      }),
    });
    render(<Inbox api={api} />);
    const rows = await screen.findAllByTestId("inbox-item-button");
    fireEvent.click(rows[1]);
    fireEvent.change(select(), { target: { value: INFO.id } });
    fireEvent.click(addButton());
    const detail = screen.getByTestId("inbox-detail-region");
    await waitFor(() =>
      expect(within(detail).getByRole("heading", { name: "C" })).toBeTruthy(),
    );
  });
});

describe("inbox empty and error states", () => {
  it("guides the student when the inbox is empty", async () => {
    render(<Inbox api={stubApi({ listInbox: vi.fn(() => ok([])) })} />);
    expect((await screen.findByTestId("inbox-empty-region")).textContent).toContain(
      "Nothing waiting to be added.",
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

it("shows a course created from the Inbox in the sidebar without navigating", async () => {
  let inbox = [inboxDocument()];
  let courses: Course[] = [];
  const api = stubApi({
    listInbox: () => ok(inbox),
    listCourses: () => ok(courses),
    editMetadata: async (_id, update) => {
      courses = [update.course!];
      inbox = [];
      return ok({
        documentId: "doc-1", revision: 5, courseId: update.course!.id, title: update.title,
        folder: update.folder, tags: update.tags, authorityNote: update.authorityNote,
      });
    },
  }) as LibraryApi;
  const queue = createImportQueue(api, createImportMemory(memoryStore()));
  window.location.hash = "#/inbox";
  render(<App api={api} queue={queue} pickFiles={null} />);
  const nav = screen.getByRole("navigation", { name: "Library" });
  expect(within(nav).queryByTestId("nav-course-link")).toBeNull();
  fireEvent.change(await screen.findByTestId("inbox-new-course-input"), { target: { value: "PDF Test Course" } });
  fireEvent.click(addButton());
  const link = await within(nav).findByTestId("nav-course-link");
  expect(link.getAttribute("href")).toBe("#/courses/pdf-test-course");
  expect(window.location.hash).toBe("#/inbox");
});
