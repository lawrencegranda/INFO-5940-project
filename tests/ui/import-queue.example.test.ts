import { describe, expect, it, vi } from "vitest";
import {
  LIBRARY_UNREACHABLE,
  type ApiResult,
  type Course,
  type SaveRequest,
  type SaveResult,
  type StoredDocument,
} from "../../src/ui/api.ts";
import {
  createImportMemory,
  memoryStore,
  type PickedHandle,
} from "../../src/ui/import-memory.ts";
import {
  countRows,
  createImportQueue,
  filesFromEntries,
  NOT_SENT_STOPPED,
  NOT_SENT_UNREACHABLE,
  statusText,
  summaryLine,
  type DroppedEntry,
  type ImportEntry,
  type ImportQueue,
  type ImportQueueApi,
} from "../../src/ui/import-queue.ts";

const INFO = { id: "info-5940", title: "INFO 5940" };
const CS = { id: "cs-4780", title: "CS 4780" };

const ok = <T>(value: T): Promise<ApiResult<T>> => Promise.resolve({ kind: "ok", value });
const notFound = <T>(): Promise<ApiResult<T>> => Promise.resolve({ kind: "not-found" });

function stored(documentId: string, jobId: string | null = "job"): SaveResult {
  return {
    stored: true,
    documentId,
    versionId: "v1",
    firstSaved: "2026-12-09",
    lastConfirmed: "2026-12-09",
    jobId,
  };
}

function stubApi(overrides: Partial<ImportQueueApi> = {}): ImportQueueApi {
  let id = 0;
  return {
    save: vi.fn(() => {
      id += 1;
      return ok(stored(`doc-${id}`));
    }),
    listCourses: vi.fn(() => ok<Course[]>([CS, INFO])),
    readDocument: vi.fn(() => notFound<StoredDocument>()),
    ...overrides,
  };
}

const text = (value: string) => new File([value], "x.txt");
const dropped = (name: string, contents: string, path = ""): ImportEntry => ({
  name,
  path,
  handle: null,
  file: new File([contents], name),
});

function fakeHandle(entry: string, name: string, read: () => File): PickedHandle {
  const handle = {
    entry,
    name,
    getFile: async () => read(),
    isSameEntry: async (other: PickedHandle) => (other as typeof handle).entry === entry,
  };
  return handle;
}

const picked = (handle: PickedHandle): ImportEntry => ({
  name: handle.name,
  path: "",
  handle,
  file: null,
});

async function settle(queue: ImportQueue) {
  await vi.waitFor(() => {
    const snapshot = queue.getSnapshot();
    expect(snapshot.running).toBe(false);
    expect(snapshot.rows.every((row) => row.state !== "waiting" && row.state !== "saving")).toBe(
      true,
    );
  });
}

const requests = (api: ImportQueueApi) =>
  (api.save as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0] as SaveRequest);
const identity = (request: SaveRequest) =>
  request.place.kind === "local" ? request.place.importIdentity : null;
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("import identity", () => {
  it("saves a picked file with its remembered identity", async () => {
    const remembered = fakeHandle("a", "week3.pdf", () => text("x"));
    const memory = createImportMemory(
      memoryStore([{ importIdentity: "remembered-1", handle: remembered }]),
    );
    const api = stubApi();
    const queue = createImportQueue(api, memory);
    await queue.add([picked(fakeHandle("a", "week3.pdf", () => text("week three")))], null);
    await settle(queue);
    const [request] = requests(api);
    expect(request.place).toEqual({
      kind: "local",
      importIdentity: "remembered-1",
      displayName: "week3.pdf",
    });
    expect(decode(request.bytes)).toBe("week three");
  });

  it("uses the same identity when the same file is picked again with changed bytes", async () => {
    let contents = "draft one";
    const api = stubApi();
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    const handle = () => fakeHandle("b", "notes.txt", () => text(contents));
    await queue.add([picked(handle())], null);
    await settle(queue);
    contents = "draft two";
    await queue.add([picked(handle())], null);
    await settle(queue);
    const [first, second] = requests(api);
    expect(identity(second)).toBe(identity(first));
    expect(decode(first.bytes)).toBe("draft one");
    expect(decode(second.bytes)).toBe("draft two");
  });

  it("gives a dropped file a new identity every time", async () => {
    const api = stubApi();
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add([dropped("reading.txt", "same")], null);
    await queue.add([dropped("reading.txt", "same")], null);
    await settle(queue);
    expect(new Set(requests(api).map(identity)).size).toBe(2);
  });

  it("sends a file picked twice in one import once", async () => {
    const api = stubApi();
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    const read = () => text("same file");
    await queue.add(
      [picked(fakeHandle("c", "a.pdf", read)), picked(fakeHandle("c", "a.pdf", read))],
      null,
    );
    await settle(queue);
    expect(requests(api)).toHaveLength(1);
    expect(queue.getSnapshot().rows).toHaveLength(1);
  });
});

describe("where a file went", () => {
  it("does not ask where a new file went", async () => {
    const api = stubApi();
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add([dropped("a.txt", "a")], INFO);
    await settle(queue);
    const [row] = queue.getSnapshot().rows;
    expect(statusText(row)).toBe("Saved to INFO 5940");
    expect(api.readDocument).not.toHaveBeenCalled();
  });

  it("says a file the library already has is in the course it was first added to", async () => {
    const api = stubApi({
      save: vi.fn(() => ok(stored("doc-old", null))),
      readDocument: vi.fn((courseId: string) =>
        courseId === INFO.id ? ok({} as StoredDocument) : notFound<StoredDocument>(),
      ),
    });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add([dropped("week3.pdf", "old bytes")], CS);
    await settle(queue);
    const [row] = queue.getSnapshot().rows;
    expect(row.state).toBe("already");
    expect(statusText(row)).toBe("Already in INFO 5940");
  });

  it("says a file the library already has in no course is in the inbox", async () => {
    const api = stubApi({ save: vi.fn(() => ok(stored("doc-old", null))) });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add([dropped("week3.pdf", "old bytes")], null);
    await settle(queue);
    expect(statusText(queue.getSnapshot().rows[0])).toBe("Already in the inbox");
  });

  it("shows the folder a dropped file came from first", async () => {
    const queue = createImportQueue(stubApi(), createImportMemory(memoryStore()));
    await queue.add([dropped("a.txt", "a", "Week 3/")], null);
    await settle(queue);
    expect(statusText(queue.getSnapshot().rows[0])).toBe("Week 3/ · Saved to the inbox");
  });
});

describe("files that are not saved", () => {
  it("shows the library's reason for an empty file", async () => {
    const api = stubApi({
      save: vi.fn(() => ok<SaveResult>({ stored: false, reason: "No bytes arrived." })),
    });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add([dropped("empty.txt", "")], null);
    await settle(queue);
    const [row] = queue.getSnapshot().rows;
    expect(row.state).toBe("failed");
    expect(statusText(row)).toBe("No bytes arrived.");
  });

  it("stops when the library stops answering and says how many were not sent", async () => {
    const api = stubApi({
      save: vi.fn(() => Promise.resolve<ApiResult<SaveResult>>({
        kind: "error",
        message: LIBRARY_UNREACHABLE,
      })),
    });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    const many = Array.from({ length: 20 }, (_, index) => dropped(`f${index}.txt`, "x"));
    await queue.add(many, null);
    await settle(queue);
    const snapshot = queue.getSnapshot();
    // Only the files already on their way were sent.
    expect((api.save as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThanOrEqual(4);
    expect(snapshot.unreachable).toBe(true);
    const notSent = snapshot.rows.filter((row) => row.reason === NOT_SENT_UNREACHABLE).length;
    expect(notSent).toBe(20 - (api.save as ReturnType<typeof vi.fn>).mock.calls.length);
    expect(summaryLine(snapshot.rows, countRows(snapshot.rows), false, true)).toBe(
      `The library stopped answering. ${notSent} files weren't sent.`,
    );
  });

  it("marks files not sent yet when the student stops, and sends them on try again", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let id = 0;
    const api = stubApi({
      save: vi.fn(async () => {
        await gate;
        id += 1;
        return { kind: "ok", value: stored(`doc-${id}`) } as ApiResult<SaveResult>;
      }),
    });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add(
      Array.from({ length: 10 }, (_, index) => dropped(`f${index}.txt`, `x${index}`)),
      null,
    );
    queue.stop();
    release();
    await settle(queue);
    let counts = countRows(queue.getSnapshot().rows);
    expect(counts.saved).toBe(4);
    expect(counts.failed).toBe(6);
    expect(queue.getSnapshot().rows.filter((row) => row.reason === NOT_SENT_STOPPED)).toHaveLength(
      6,
    );

    queue.retryFailed();
    await settle(queue);
    counts = countRows(queue.getSnapshot().rows);
    expect(counts.saved).toBe(10);
    expect(counts.failed).toBe(0);
    expect(summaryLine(queue.getSnapshot().rows, counts, false, false)).toBe("Done. 10 saved.");
  });

  it("sends no more than four files at once", async () => {
    let inFlight = 0;
    let most = 0;
    let id = 0;
    const api = stubApi({
      save: vi.fn(async () => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        id += 1;
        return { kind: "ok", value: stored(`doc-${id}`) } as ApiResult<SaveResult>;
      }),
    });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add(Array.from({ length: 30 }, (_, index) => dropped(`f${index}`, "x")), null);
    await settle(queue);
    expect(most).toBe(4);
    expect(countRows(queue.getSnapshot().rows).saved).toBe(30);
  });
});

describe("summary line", () => {
  it("names saved, already saved, and not saved files", async () => {
    let call = 0;
    const api = stubApi({
      save: vi.fn(() => {
        call += 1;
        if (call === 1) return ok<SaveResult>({ stored: false, reason: "No bytes arrived." });
        if (call === 2) return ok(stored("old", null));
        return ok(stored(`doc-${call}`));
      }),
    });
    const queue = createImportQueue(api, createImportMemory(memoryStore()));
    await queue.add([dropped("a", ""), dropped("b", "b"), dropped("c", "c")], null);
    await settle(queue);
    const rows = queue.getSnapshot().rows;
    expect(summaryLine(rows, countRows(rows), false, false)).toBe(
      "Done. 1 saved, 1 already saved, 1 not saved.",
    );
  });
});

describe("dropped folders", () => {
  function fileEntry(name: string, contents = "x"): DroppedEntry {
    return {
      name,
      isFile: true,
      isDirectory: false,
      file: (success) => success(new File([contents], name)),
    };
  }
  function folder(name: string, children: DroppedEntry[]): DroppedEntry {
    return {
      name,
      isFile: false,
      isDirectory: true,
      createReader: () => {
        let read = false;
        return {
          readEntries: (success) => {
            success(read ? [] : children);
            read = true;
          },
        };
      },
    };
  }

  it("lists every file inside a dropped folder with the folder it came from", async () => {
    const found = await filesFromEntries([
      fileEntry("syllabus.pdf"),
      folder("Week 3", [fileEntry("slides.pdf"), fileEntry(".DS_Store"), folder("Lab", [fileEntry("lab.txt")])]),
    ]);
    expect(found.map((entry) => [entry.path, entry.name])).toEqual([
      ["", "syllabus.pdf"],
      ["Week 3/", "slides.pdf"],
      ["Week 3/Lab/", "lab.txt"],
    ]);
  });
});
