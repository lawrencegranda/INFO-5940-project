// @vitest-environment happy-dom
// Follow-up plan Step 2: "Remove from library" in the Inbox details and in a
// saved file's Details panel, with an inline question, then back to the inbox
// or the course's files. Import's "Imported before" no longer lists the file.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ApiResult,
  type Course,
  type DocumentJob,
  type FilingResult,
  type LibraryJob,
  type StoredDocument,
} from "../../src/ui/api.ts";
import { Courses, forgetCourseViews, type CoursesApi } from "../../src/ui/screens/Course.tsx";
import { ImportHistory } from "../../src/ui/screens/ImportHistory.tsx";
import { Inbox, type InboxApi } from "../../src/ui/screens/Inbox.tsx";
import { RemoveDocument, removeQuestion } from "../../src/ui/screens/Remove.tsx";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T12:00:00") });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  forgetCourseViews();
  window.location.hash = "";
});

const INFO: Course = { id: "info-5940", title: "INFO 5940" };

function job(overrides: Partial<DocumentJob> = {}): DocumentJob {
  return { id: "job-1", kind: "text-read", status: "succeeded", message: null, attempts: 1, ...overrides };
}

function doc(overrides: Partial<StoredDocument> = {}): StoredDocument {
  return {
    id: "preview",
    courseId: null,
    title: null,
    documentTitle: "Feedback.pdf",
    folder: "",
    tags: [],
    authorityNote: "",
    revision: 1,
    currentVersionId: "v2",
    firstSaved: "2026-12-13",
    lastConfirmed: null,
    copies: 2,
    notices: [],
    places: [{ kind: "web", label: "https://canvas.example.edu/courses/1/files/16272113" }],
    jobs: [job()],
    ...overrides,
  };
}

const ok = <T,>(value: T): Promise<ApiResult<T>> => Promise.resolve({ kind: "ok", value });

// The details appear after an async load, so React commits them outside act()
// and runs their effects later, in a scheduler task (setImmediate in Node).
// RemoveDocument's mount effect sets it to "idle"; if that effect runs after a
// click, it closes the question the click just opened. findBy* can return
// before that task runs (it waits on a setTimeout), so wait one setImmediate
// turn before clicking.
async function afterMountEffects(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

async function findReady(testId: string): Promise<HTMLElement> {
  await screen.findByTestId(testId);
  await afterMountEffects();
  return screen.getByTestId(testId);
}

function inboxApi(documents: StoredDocument[], overrides: Partial<InboxApi> = {}) {
  let left = [...documents];
  const removeDocument = vi.fn(async (documentId: string) => {
    left = left.filter((document) => document.id !== documentId);
    return { kind: "ok", value: { removed: true } } as ApiResult<{ removed: true }>;
  });
  const api: InboxApi = {
    listInbox: vi.fn(() => ok(left)),
    listCourses: vi.fn(() => ok<Course[]>([INFO])),
    retryJob: vi.fn(() => ok({} as LibraryJob)),
    filingSuggestion: vi.fn(() => ok<FilingResult>({ status: "no-model" })),
    editMetadata: vi.fn(() => Promise.resolve<ApiResult<never>>({ kind: "error", message: "Not stubbed." })),
    removeDocument,
    ...overrides,
  };
  return api;
}

describe("remove question", () => {
  it("names the file and how many saved copies go with it", () => {
    expect(removeQuestion("Feedback.pdf", 2)).toBe("Remove “Feedback.pdf” and its 2 saved copies? This can't be undone.");
    expect(removeQuestion("Feedback.pdf", 1)).toBe("Remove “Feedback.pdf” and its saved copy? This can't be undone.");
    expect(removeQuestion("Feedback.pdf", undefined)).toBe("Remove “Feedback.pdf”? This can't be undone.");
  });
});

describe("remove from the inbox", () => {
  it("asks in place, removes on Remove, and says what was removed", async () => {
    const api = inboxApi([doc(), doc({ id: "notes", documentTitle: "Week 3 notes", copies: 1 })]);
    render(<Inbox api={api} pollMs={60_000} />);
    const trigger = await findReady("inbox-remove-button");
    fireEvent.click(trigger);
    const question = screen.getByTestId("inbox-remove-question-text");
    expect(question.textContent).toBe("Remove “Feedback.pdf” and its 2 saved copies? This can't be undone.");
    // "Keep" has focus, so Enter does not remove by accident.
    expect(document.activeElement).toBe(screen.getByTestId("inbox-remove-keep-button"));
    expect(api.removeDocument).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    await waitFor(() => expect(screen.getByTestId("inbox-removed-text").textContent).toBe("Removed “Feedback.pdf”."));
    expect(api.removeDocument).toHaveBeenCalledWith("preview", 2, {
      expectedRevision: 1,
      expectedCurrentVersionId: "v2",
    });
    const rows = screen.getAllByTestId("inbox-item-row");
    expect(rows.map((row) => row.getAttribute("data-document-id"))).toEqual(["notes"]);
    expect(within(screen.getByTestId("inbox-detail-region")).getByRole("heading", { level: 2 }).textContent).toBe("Week 3 notes");
    expect(document.activeElement).toBe(screen.getByTestId("inbox-removed-text"));
  });

  it("keeps the file on Keep or Escape and puts focus back on the action", async () => {
    const api = inboxApi([doc()]);
    render(<Inbox api={api} pollMs={60_000} />);
    fireEvent.click(await findReady("inbox-remove-button"));
    fireEvent.click(screen.getByTestId("inbox-remove-keep-button"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("inbox-remove-button")));
    expect(screen.queryByTestId("inbox-remove-region")).toBeNull();

    fireEvent.click(screen.getByTestId("inbox-remove-button"));
    fireEvent.keyDown(screen.getByTestId("inbox-remove-keep-button"), { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("inbox-remove-button")));
    expect(api.removeDocument).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("inbox-item-row")).toHaveLength(1);
  });

  it("removes nothing and shows the reason when the library is off", async () => {
    const api = inboxApi([doc()], {
      removeDocument: vi.fn(() =>
        Promise.resolve<ApiResult<{ removed: true }>>({ kind: "error", message: "The library is not answering at 127.0.0.1:4310." }),
      ),
    });
    render(<Inbox api={api} pollMs={60_000} />);
    fireEvent.click(await findReady("inbox-remove-button"));
    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    const problem = await screen.findByTestId("inbox-remove-problem-text");
    expect(problem.textContent).toBe("Nothing was removed. The library is not answering at 127.0.0.1:4310.");
    expect(screen.getAllByTestId("inbox-item-row")).toHaveLength(1);
    expect(screen.getByTestId("inbox-removed-text").hidden).toBe(true);
    // The question stays, so the student can try again or keep the file.
    expect((screen.getByTestId("inbox-remove-confirm-button") as HTMLButtonElement).disabled).toBe(false);
  });

  it("removes a file that is still being read, and its job is no longer shown", async () => {
    const reading = doc({ jobs: [job({ status: "pending", attempts: 0 })] });
    const api = inboxApi([reading]);
    render(<Inbox api={api} pollMs={60_000} />);
    await screen.findByText("Reading…");
    await afterMountEffects();
    fireEvent.click(screen.getByTestId("inbox-remove-button"));
    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    await screen.findByTestId("inbox-empty-region");
    expect(screen.queryByText("Reading…")).toBeNull();
    expect(screen.queryByTestId("inbox-job-text-read-status-text")).toBeNull();
  });
});

describe("remove from a saved file page", () => {
  it("removes from the Details panel and opens the course's files, which say so", async () => {
    let files = [doc({ id: "syllabus", courseId: INFO.id, documentTitle: "Syllabus", copies: 1 })];
    const api: CoursesApi = {
      listCourses: vi.fn(() => ok([INFO])),
      listCourseDocuments: vi.fn(() => ok(files)),
      readConflicts: vi.fn(() => ok({ courseId: INFO.id, results: [], notBuilt: [], factsBuilding: [] })),
      searchText: vi.fn(() => ok({ status: "ok", mode: "keyword", items: [] } as never)),
      editMetadata: vi.fn(() => Promise.resolve<ApiResult<never>>({ kind: "error", message: "Not stubbed." })),
      readDocument: vi.fn(() => ok(files[0])),
      readHistory: vi.fn(() => ok([{ id: "v2", firstSaved: "2026-12-13", lastConfirmed: "2026-12-13", current: true }])),
      readOriginal: vi.fn(() => ok(new TextEncoder().encode("Syllabus text"))),
      retryJob: vi.fn(() => ok({} as LibraryJob)),
      removeDocument: vi.fn(async () => {
        files = [];
        return { kind: "ok", value: { removed: true } } as ApiResult<{ removed: true }>;
      }),
    };
    const view = render(
      <Courses api={api} route={{ kind: "document", courseId: INFO.id, documentId: "syllabus", item: null }} focusHeading={false} pollMs={0} today="2026-12-13" />,
    );
    const details = await findReady("document-details-region");
    fireEvent.click(within(details).getByTestId("document-remove-button"));
    expect(screen.getByTestId("document-remove-question-text").textContent).toBe(
      "Remove “Syllabus” and its saved copy? This can't be undone.",
    );
    fireEvent.click(screen.getByTestId("document-remove-confirm-button"));
    await waitFor(() => expect(window.location.hash).toBe("#/courses/info-5940/files"));
    expect(api.removeDocument).toHaveBeenCalledWith("syllabus", 1, {
      expectedRevision: 1,
      expectedCurrentVersionId: "v2",
    });

    view.rerender(
      <Courses api={api} route={{ kind: "files", courseId: INFO.id }} focusHeading={false} pollMs={0} today="2026-12-13" />,
    );
    expect((await screen.findByTestId("files-removed-text")).textContent).toBe("Removed “Syllabus”.");
  });

  it("hides the action while the details are being edited", async () => {
    const api = {
      listCourses: vi.fn(() => ok([INFO])),
      listCourseDocuments: vi.fn(() => ok([])),
      readConflicts: vi.fn(() => ok({ courseId: INFO.id, results: [], notBuilt: [], factsBuilding: [] })),
      searchText: vi.fn(),
      editMetadata: vi.fn(),
      readDocument: vi.fn(() => ok(doc({ courseId: INFO.id }))),
      readHistory: vi.fn(() => ok([{ id: "v2", firstSaved: "2026-12-13", lastConfirmed: "2026-12-13", current: true }])),
      readOriginal: vi.fn(() => ok(new Uint8Array())),
      retryJob: vi.fn(),
      removeDocument: vi.fn(),
    } as unknown as CoursesApi;
    render(<Courses api={api} route={{ kind: "document", courseId: INFO.id, documentId: "preview", item: null }} focusHeading={false} pollMs={0} />);
    await findReady("document-remove-button");
    fireEvent.click(screen.getByTestId("details-edit-button"));
    expect(screen.queryByTestId("document-remove-button")).toBeNull();
  });

  it("does not hijack navigation or show a stale removal notice if the student navigates away while removal is pending", async () => {
    let resolveRemove!: (value: ApiResult<{ removed: true }>) => void;
    const files = [doc({ id: "slow-doc", courseId: INFO.id, documentTitle: "Slow Doc", copies: 1 })];
    const api = {
      listCourses: vi.fn(() => ok([INFO])),
      listCourseDocuments: vi.fn(() => ok(files)),
      readConflicts: vi.fn(() => ok({ courseId: INFO.id, results: [], notBuilt: [], factsBuilding: [] })),
      searchText: vi.fn(),
      editMetadata: vi.fn(),
      readDocument: vi.fn(() => ok(files[0])),
      readHistory: vi.fn(() => ok([{ id: "v2", firstSaved: "2026-12-13", lastConfirmed: "2026-12-13", current: true }])),
      readOriginal: vi.fn(() => ok(new Uint8Array())),
      retryJob: vi.fn(),
      removeDocument: vi.fn(() => new Promise<ApiResult<{ removed: true }>>((resolve) => { resolveRemove = resolve; })),
    } as unknown as CoursesApi;
    window.location.hash = "#/courses/info-5940/documents/slow-doc";
    const view = render(<Courses api={api} route={{ kind: "document", courseId: INFO.id, documentId: "slow-doc", item: null }} focusHeading={false} pollMs={0} />);
    fireEvent.click(await findReady("document-remove-button"));
    fireEvent.click(screen.getByTestId("document-remove-confirm-button"));
    window.location.hash = "#/courses/info-5940/files";
    resolveRemove({ kind: "ok", value: { removed: true } });
    await Promise.resolve();
    await Promise.resolve();
    expect(window.location.hash).toBe("#/courses/info-5940/files");
    view.rerender(<Courses api={api} route={{ kind: "files", courseId: INFO.id }} focusHeading={false} pollMs={0} />);
    await screen.findByTestId("files-search-input");
    expect(screen.queryByTestId("files-removed-text")).toBeNull();
  });

  it("still navigates to Files if ?item= changed on the same document before confirming removal", async () => {
    const files = [doc({ id: "item-doc", courseId: INFO.id, documentTitle: "Item Doc", copies: 1 })];
    const api = {
      listCourses: vi.fn(() => ok([INFO])),
      listCourseDocuments: vi.fn(() => ok(files)),
      readConflicts: vi.fn(() => ok({ courseId: INFO.id, results: [], notBuilt: [], factsBuilding: [] })),
      searchText: vi.fn(),
      editMetadata: vi.fn(),
      readDocument: vi.fn(() => ok(files[0])),
      readHistory: vi.fn(() => ok([{ id: "v2", firstSaved: "2026-12-13", lastConfirmed: "2026-12-13", current: true }])),
      readOriginal: vi.fn(() => ok(new Uint8Array())),
      retryJob: vi.fn(),
      removeDocument: vi.fn(async () => ({ kind: "ok", value: { removed: true } } as ApiResult<{ removed: true }>)),
    } as unknown as CoursesApi;
    window.location.hash = "#/courses/info-5940/documents/item-doc";
    render(<Courses api={api} route={{ kind: "document", courseId: INFO.id, documentId: "item-doc", item: null }} focusHeading={false} pollMs={0} />);
    await findReady("document-remove-button");
    window.location.hash = "#/courses/info-5940/documents/item-doc?item=ps1";
    fireEvent.click(screen.getByTestId("document-remove-button"));
    fireEvent.click(screen.getByTestId("document-remove-confirm-button"));
    await waitFor(() => expect(window.location.hash).toBe("#/courses/info-5940/files"));
  });

  it("reopens confirmation with the updated copy count when a newer copy arrived", async () => {
    const api = inboxApi([doc({ copies: 1 })], {
      removeDocument: vi
        .fn()
        .mockResolvedValueOnce({ kind: "conflict", revision: 2 } as ApiResult<{ removed: true }>)
        .mockResolvedValueOnce({ kind: "ok", value: { removed: true } } as ApiResult<{ removed: true }>),
    });
    render(<Inbox api={api} pollMs={60_000} />);
    fireEvent.click(await findReady("inbox-remove-button"));
    expect(screen.getByTestId("inbox-remove-question-text").textContent).toBe(
      "Remove “Feedback.pdf” and its saved copy? This can't be undone.",
    );
    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    await waitFor(() =>
      expect(screen.getByTestId("inbox-remove-question-text").textContent).toBe(
        "Remove “Feedback.pdf” and its 2 saved copies? This can't be undone.",
      ),
    );
    expect(screen.getByTestId("inbox-remove-problem-text").textContent).toContain("newer copy");
    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    await waitFor(() =>
      expect(api.removeDocument).toHaveBeenLastCalledWith("preview", 2, {
        expectedRevision: 1,
        expectedCurrentVersionId: "v2",
      }),
    );
  });

  it("freezes copy count and revision during polling refreshes while confirmation is open", async () => {
    const initialDoc = doc({
      id: "poll-doc",
      documentTitle: "Polled.pdf",
      copies: 1,
      revision: 1,
      currentVersionId: "v1",
      jobs: [job({ status: "pending", attempts: 0 })],
    });
    const updatedDoc = doc({
      id: "poll-doc",
      documentTitle: "Polled.pdf",
      copies: 2,
      revision: 2,
      currentVersionId: "v2",
      jobs: [job({ status: "succeeded", attempts: 1 })],
    });
    let listCalls = 0;
    const api = inboxApi([initialDoc], {
      listInbox: vi.fn(async () => {
        listCalls += 1;
        return { kind: "ok", value: [listCalls === 1 ? initialDoc : updatedDoc] } as ApiResult<StoredDocument[]>;
      }),
      removeDocument: vi.fn(async () => ({
        kind: "conflict",
        revision: 2,
        copies: 2,
        documentRevision: 2,
        currentVersionId: "v2",
      })),
    });
    render(<Inbox api={api} pollMs={20} />);
    fireEvent.click(await findReady("inbox-remove-button"));
    expect(screen.getByTestId("inbox-remove-question-text").textContent).toBe(
      "Remove “Polled.pdf” and its saved copy? This can't be undone.",
    );
    await waitFor(() => expect(listCalls).toBeGreaterThanOrEqual(2));
    // Displayed question must stay frozen on the snapshot opened by the user.
    expect(screen.getByTestId("inbox-remove-question-text").textContent).toBe(
      "Remove “Polled.pdf” and its saved copy? This can't be undone.",
    );
    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    await waitFor(() =>
      expect(api.removeDocument).toHaveBeenCalledWith("poll-doc", 1, {
        expectedRevision: 1,
        expectedCurrentVersionId: "v1",
      }),
    );
    expect(screen.getByTestId("inbox-remove-question-text").textContent).toBe(
      "Remove “Polled.pdf” and its 2 saved copies? This can't be undone.",
    );
  });

  it("reloads parent Inbox and CourseDocument views when RemoveDocument hits a conflict", async () => {
    const onConflict = vi.fn();
    const onRemoved = vi.fn();
    const removeDocument = vi.fn(async () => ({
      kind: "conflict" as const,
      revision: 2,
      copies: 2,
      documentRevision: 2,
      currentVersionId: "v2",
    }));
    render(
      <RemoveDocument
        api={{ removeDocument }}
        documentId="doc-conflict"
        name="Syllabus.pdf"
        copies={1}
        revision={1}
        currentVersionId="v1"
        onConflict={onConflict}
        onRemoved={onRemoved}
        testIdPrefix="details"
      />,
    );
    fireEvent.click(screen.getByTestId("details-remove-button"));
    fireEvent.click(screen.getByTestId("details-remove-confirm-button"));
    await waitFor(() => expect(onConflict).toHaveBeenCalledOnce());
    expect(onRemoved).not.toHaveBeenCalled();
    cleanup();

    const files = [doc({ id: "conflict-doc", courseId: INFO.id, documentTitle: "Conflict Doc", copies: 1, revision: 1 })];
    const courseApi = {
      listCourses: vi.fn(() => ok([INFO])),
      listCourseDocuments: vi.fn(() => ok(files)),
      readConflicts: vi.fn(() => ok({ courseId: INFO.id, results: [], notBuilt: [], factsBuilding: [] })),
      searchText: vi.fn(),
      editMetadata: vi.fn(),
      readDocument: vi.fn(() => ok(files[0])),
      readHistory: vi.fn(() => ok([{ id: "v2", firstSaved: "2026-12-13", lastConfirmed: "2026-12-13", current: true }])),
      readOriginal: vi.fn(() => ok(new Uint8Array())),
      retryJob: vi.fn(),
      removeDocument: vi.fn(async () => ({
        kind: "conflict" as const,
        revision: 2,
        copies: 2,
        documentRevision: 2,
        currentVersionId: "v2",
      })),
    } as unknown as CoursesApi;
    render(<Courses api={courseApi} route={{ kind: "document", courseId: INFO.id, documentId: "conflict-doc", item: null }} focusHeading={false} pollMs={0} />);
    await findReady("document-remove-button");
    const readsBefore = (courseApi.readDocument as ReturnType<typeof vi.fn>).mock.calls.length;
    fireEvent.click(screen.getByTestId("document-remove-button"));
    fireEvent.click(screen.getByTestId("document-remove-confirm-button"));
    await waitFor(() =>
      expect((courseApi.readDocument as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(readsBefore),
    );
    cleanup();

    const inboxRef = inboxApi([doc({ id: "inbox-conflict", documentTitle: "InboxConflict.pdf", copies: 1, revision: 1 })], {
      removeDocument: vi.fn(async () => ({
        kind: "conflict" as const,
        revision: 2,
        copies: 2,
        documentRevision: 2,
        currentVersionId: "v2",
      })),
    });
    render(<Inbox api={inboxRef} pollMs={60_000} />);
    fireEvent.click(await findReady("inbox-remove-button"));
    const inboxLoadsBefore = (inboxRef.listInbox as ReturnType<typeof vi.fn>).mock.calls.length;
    fireEvent.click(screen.getByTestId("inbox-remove-confirm-button"));
    await waitFor(() =>
      expect((inboxRef.listInbox as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(inboxLoadsBefore),
    );
  });
});

describe("Imported before after a removal", () => {
  it("no longer lists the removed file on the next visit", async () => {
    let inbox = [
      doc({ id: "notes", documentTitle: "", places: [{ kind: "local", label: "Week 14 notes.txt" }], firstSaved: "2026-12-12" }),
      doc({ id: "preview", documentTitle: "", places: [{ kind: "local", label: "Feedback.pdf" }] }),
    ];
    const api = {
      listInbox: vi.fn(async () => ({ kind: "ok", value: inbox })),
      listCourses: vi.fn(async () => ({ kind: "ok", value: [] })),
      listCourseDocuments: vi.fn(async () => ({ kind: "ok", value: [] })),
    } as never;
    const first = render(<ImportHistory api={api} refresh="0" />);
    expect((await screen.findAllByTestId("import-history-name-text")).map((row) => row.textContent)).toEqual([
      "Feedback.pdf",
      "Week 14 notes.txt",
    ]);
    first.unmount();
    inbox = inbox.filter((document) => document.id !== "preview");
    render(<ImportHistory api={api} refresh="0" />);
    await waitFor(() =>
      expect(screen.getAllByTestId("import-history-name-text").map((row) => row.textContent)).toEqual([
        "Week 14 notes.txt",
      ]),
    );
  });
});
