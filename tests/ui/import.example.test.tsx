// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApiResult,
  Course,
  SaveResult,
  StoredDocument,
} from "../../src/ui/api.ts";
import type { SaveRequest } from "../../src/ui/api.ts";
import {
  createImportMemory,
  memoryStore,
  type PickedHandle,
} from "../../src/ui/import-memory.ts";
import { Import, type ImportApi } from "../../src/ui/screens/Import.tsx";

afterEach(cleanup);

const INFO = { id: "info-5940", title: "INFO 5940" };
const CS = { id: "cs-4780", title: "CS 4780" };

function ok<T>(value: T): Promise<ApiResult<T>> {
  return Promise.resolve({ kind: "ok", value });
}

const notFound = <T,>(): Promise<ApiResult<T>> => Promise.resolve({ kind: "not-found" });

function storedNew(documentId = "doc-1"): SaveResult {
  return {
    stored: true,
    documentId,
    versionId: "v1",
    firstSaved: "2026-12-09",
    lastConfirmed: "2026-12-09",
    jobId: "job-1",
  };
}

function inboxDocument(id: string): StoredDocument {
  return {
    id,
    courseId: null,
    title: null,
    documentTitle: "",
    folder: "",
    tags: [],
    authorityNote: "",
    revision: 1,
    currentVersionId: "v1",
    firstSaved: "2026-12-09",
    lastConfirmed: "2026-12-09",
    notices: [],
    jobs: [],
  };
}

function stubApi(overrides: Partial<ImportApi> = {}): ImportApi {
  return {
    save: vi.fn(() => ok(storedNew())),
    listCourses: vi.fn(() => ok<Course[]>([CS, INFO])),
    listInbox: vi.fn(() => ok([inboxDocument("doc-1")])),
    readDocument: vi.fn(() => notFound<StoredDocument>()),
    ...overrides,
  };
}

// A stand-in for Chrome's file handle. Two handles are the same file when
// they share an entry id, the way `isSameEntry` compares them in Chrome.
function fakeHandle(entry: string, name: string, read: () => File): PickedHandle {
  const handle = {
    entry,
    name,
    getFile: async () => read(),
    isSameEntry: async (other: PickedHandle) => (other as typeof handle).entry === entry,
  };
  return handle;
}

const fileOf = (name: string, text: string) => new File([text], name, { type: "text/plain" });

function savedRequests(api: ImportApi): SaveRequest[] {
  return (api.save as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0] as SaveRequest);
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function chooseFiles() {
  fireEvent.click(screen.getByTestId("import-choose-button"));
}

async function drop(files: File[]) {
  fireEvent.drop(screen.getByTestId("import-drop-region"), { dataTransfer: { files } });
}

const statuses = () =>
  screen.getAllByTestId("import-result-status-text").map((node) => node.textContent);

describe("import identity", () => {
  it("saves a picked file with its remembered identity", async () => {
    const handle = fakeHandle("entry-a", "week3.pdf", () => fileOf("week3.pdf", "week three"));
    const memory = createImportMemory(memoryStore([{ importIdentity: "remembered-1", handle }]));
    const api = stubApi();
    const picked = fakeHandle("entry-a", "week3.pdf", () => fileOf("week3.pdf", "week three"));
    render(<Import api={api} memory={memory} pickFiles={async () => [picked]} />);

    await chooseFiles();
    await waitFor(() => expect(statuses()).toEqual(["Saved to the inbox"]));
    const [request] = savedRequests(api);
    expect(request.place).toEqual({
      kind: "local",
      importIdentity: "remembered-1",
      displayName: "week3.pdf",
    });
    expect(request.course).toBeNull();
    expect(text(request.bytes)).toBe("week three");
  });

  it("uses the same identity when the same file is picked again with changed bytes", async () => {
    let contents = "draft one";
    const memory = createImportMemory(memoryStore());
    const api = stubApi();
    const pick = async () => [
      fakeHandle("entry-b", "notes.txt", () => fileOf("notes.txt", contents)),
    ];
    render(<Import api={api} memory={memory} pickFiles={pick} />);

    await chooseFiles();
    await waitFor(() => expect(savedRequests(api)).toHaveLength(1));
    contents = "draft two";
    await chooseFiles();
    await waitFor(() => expect(savedRequests(api)).toHaveLength(2));

    const [first, second] = savedRequests(api);
    const identity = (request: SaveRequest) =>
      request.place.kind === "local" ? request.place.importIdentity : null;
    expect(identity(first)).toBeTruthy();
    expect(identity(second)).toBe(identity(first));
    expect(text(first.bytes)).toBe("draft one");
    expect(text(second.bytes)).toBe("draft two");
  });

  it("reads a picked file again with its identity from the row", async () => {
    let contents = "v1";
    const memory = createImportMemory(memoryStore());
    const api = stubApi();
    const handle = fakeHandle("entry-c", "slides.txt", () => fileOf("slides.txt", contents));
    render(<Import api={api} memory={memory} pickFiles={async () => [handle]} />);

    await chooseFiles();
    const again = await screen.findByTestId("import-again-button");
    expect(again.textContent).toBe("Import again");
    contents = "v2";
    fireEvent.click(again);
    await waitFor(() => expect(savedRequests(api)).toHaveLength(2));
    const [first, second] = savedRequests(api);
    expect(second.place).toEqual(first.place);
    expect(text(second.bytes)).toBe("v2");
    // Still one row for the one file.
    expect(screen.getAllByTestId("import-result-row")).toHaveLength(1);
  });

  it("gives a dropped file a new identity every time", async () => {
    const handle = fakeHandle("entry-d", "reading.txt", () => fileOf("reading.txt", "x"));
    const memory = createImportMemory(memoryStore([{ importIdentity: "remembered-2", handle }]));
    const api = stubApi();
    render(<Import api={api} memory={memory} pickFiles={async () => []} />);

    const file = fileOf("reading.txt", "same bytes");
    await drop([file]);
    await waitFor(() => expect(savedRequests(api)).toHaveLength(1));
    await drop([file]);
    await waitFor(() => expect(savedRequests(api)).toHaveLength(2));

    const identities = savedRequests(api).map((request) =>
      request.place.kind === "local" ? request.place.importIdentity : null,
    );
    expect(new Set(identities).size).toBe(2);
    expect(identities).not.toContain("remembered-2");
    // A dropped file cannot be read again from the computer.
    expect(screen.queryByTestId("import-again-button")).toBeNull();
  });
});

describe("import results", () => {
  it("shows the library's reason for an empty file and does not say it went to the inbox", async () => {
    const api = stubApi({
      save: vi.fn(() => ok<SaveResult>({ stored: false, reason: "No bytes arrived." })),
    });
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);

    await drop([fileOf("empty.txt", "")]);
    const row = await screen.findByTestId("import-result-row");
    await waitFor(() =>
      expect(within(row).getByTestId("import-result-status-text").textContent).toBe("Not saved"),
    );
    expect(within(row).getByTestId("import-result-reason-text").textContent).toBe(
      "No bytes arrived.",
    );
    expect(row.textContent).not.toContain("inbox");
    expect(api.listInbox).not.toHaveBeenCalled();
    expect(text(savedRequests(api)[0].bytes)).toBe("");
  });

  it("shows one row per file, in the order they were chosen", async () => {
    const api = stubApi();
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);
    await drop([fileOf("a.txt", "a"), fileOf("b.txt", "b"), fileOf("c.txt", "c")]);
    await waitFor(() => expect(savedRequests(api)).toHaveLength(3));
    const rows = screen.getAllByTestId("import-result-row");
    expect(rows.map((row) => row.querySelector(".row-name")?.textContent)).toEqual([
      "a.txt",
      "b.txt",
      "c.txt",
    ]);
  });

  it("saves into the chosen course", async () => {
    const api = stubApi({
      readDocument: vi.fn((courseId: string) =>
        courseId === INFO.id ? ok(inboxDocument("doc-1")) : notFound<StoredDocument>(),
      ),
    });
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);
    await screen.findByRole("option", { name: "INFO 5940" });
    fireEvent.change(screen.getByTestId("import-course-select"), {
      target: { value: INFO.id },
    });
    await drop([fileOf("syllabus.txt", "syllabus")]);
    await waitFor(() => expect(statuses()).toEqual(["Saved to INFO 5940"]));
    expect(savedRequests(api)[0].course).toEqual(INFO);
  });

  it("says a file the library already has is in the course it was first added to", async () => {
    const api = stubApi({
      save: vi.fn(() => ok<SaveResult>({ ...storedNew(), jobId: null })),
      listInbox: vi.fn(() => ok<StoredDocument[]>([])),
      readDocument: vi.fn((courseId: string) =>
        courseId === INFO.id ? ok(inboxDocument("doc-1")) : notFound<StoredDocument>(),
      ),
    });
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);
    await screen.findByRole("option", { name: "CS 4780" });
    fireEvent.change(screen.getByTestId("import-course-select"), { target: { value: CS.id } });
    await drop([fileOf("week3.pdf", "old bytes")]);
    await waitFor(() =>
      expect(statuses()).toEqual(["Already in your library, in INFO 5940"]),
    );
    expect(screen.getByTestId("import-result-reason-text").textContent).toBe(
      "It was already in INFO 5940, so it stays there.",
    );
  });

  it("says a file the library already has in the inbox is still in the inbox", async () => {
    const api = stubApi({
      save: vi.fn(() => ok<SaveResult>({ ...storedNew(), jobId: null })),
    });
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);
    await drop([fileOf("week3.pdf", "old bytes")]);
    await waitFor(() => expect(statuses()).toEqual(["Already in your library, in the inbox"]));
  });

  it("names a new course and saves into it", async () => {
    const api = stubApi({
      listCourses: vi.fn(() => ok<Course[]>([])),
      readDocument: vi.fn((courseId: string) =>
        courseId === "info-6000" ? ok(inboxDocument("doc-1")) : notFound<StoredDocument>(),
      ),
    });
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);
    fireEvent.change(screen.getByTestId("import-course-select"), {
      target: { value: "__new__" },
    });
    const choose = screen.getByTestId("import-choose-button") as HTMLButtonElement;
    expect(choose.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("import-new-course-input"), {
      target: { value: "INFO 6000" },
    });
    expect(choose.disabled).toBe(false);
    await drop([fileOf("intro.txt", "intro")]);
    await waitFor(() => expect(statuses()).toEqual(["Saved to INFO 6000"]));
    expect(savedRequests(api)[0].course).toEqual({ id: "info-6000", title: "INFO 6000" });
  });

  it("shows the library's message when a save fails and can send the file again", async () => {
    let answer: ApiResult<SaveResult> = {
      kind: "error",
      message: "The library is not answering at 127.0.0.1:4310.",
    };
    const api = stubApi({ save: vi.fn(() => Promise.resolve(answer)) });
    render(<Import api={api} memory={createImportMemory(memoryStore())} pickFiles={null} />);
    await drop([fileOf("notes.txt", "notes")]);
    await waitFor(() => expect(statuses()).toEqual(["Not saved"]));
    expect(screen.getByTestId("import-result-reason-text").textContent).toContain(
      "not answering",
    );
    answer = { kind: "ok", value: storedNew() };
    fireEvent.click(screen.getByTestId("import-again-button"));
    await waitFor(() => expect(statuses()).toEqual(["Saved to the inbox"]));
    const [first, second] = savedRequests(api);
    expect(second.place).toEqual(first.place);
    expect(text(second.bytes)).toBe("notes");
  });
});
