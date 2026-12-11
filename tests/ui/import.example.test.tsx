// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApiResult,
  Course,
  SaveRequest,
  SaveResult,
  StoredDocument,
} from "../../src/ui/api.ts";
import {
  createImportMemory,
  memoryStore,
  type PickedHandle,
} from "../../src/ui/import-memory.ts";
import { createImportQueue, type ImportQueueApi } from "../../src/ui/import-queue.ts";
import { Import } from "../../src/ui/screens/Import.tsx";

afterEach(cleanup);

const INFO = { id: "info-5940", title: "INFO 5940" };
const CS = { id: "cs-4780", title: "CS 4780" };

const ok = <T,>(value: T): Promise<ApiResult<T>> => Promise.resolve({ kind: "ok", value });
const notFound = <T,>(): Promise<ApiResult<T>> => Promise.resolve({ kind: "not-found" });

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

function setup(overrides: Partial<ImportQueueApi> = {}, pickFiles: (() => Promise<PickedHandle[]>) | null = null) {
  const api = stubApi(overrides);
  const queue = createImportQueue(api, createImportMemory(memoryStore()));
  const view = render(<Import api={api} queue={queue} pickFiles={pickFiles} />);
  return { api, queue, view };
}

const file = (name: string, contents = name) => new File([contents], name);
const drop = (files: File[]) =>
  fireEvent.drop(screen.getByTestId("import-drop-region"), { dataTransfer: { files } });
const requests = (api: ImportQueueApi) =>
  (api.save as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0] as SaveRequest);
const names = () => screen.getAllByTestId("import-result-name-text").map((node) => node.textContent);
const statuses = () =>
  screen.getAllByTestId("import-result-status-text").map((node) => node.textContent);
const summary = () => screen.getByTestId("import-summary-text").textContent;

async function done() {
  await waitFor(() => expect(summary()).toMatch(/^Done\./));
}

describe("import screen", () => {
  it("shows no results until something is imported", () => {
    setup();
    expect(screen.queryByTestId("import-results-toggle")).toBeNull();
    expect(screen.getByText("Drop files or folders here")).toBeTruthy();
  });

  it("lists a small import as one plain list with problems first", async () => {
    let call = 0;
    const { api } = setup({
      save: vi.fn(() => {
        call += 1;
        return call === 2
          ? ok<SaveResult>({ stored: false, reason: "No bytes arrived." })
          : ok(stored(`doc-${call}`));
      }),
    });
    drop([file("a.txt"), file("empty.txt", ""), file("c.txt")]);
    await done();
    expect(names()).toEqual(["empty.txt", "a.txt", "c.txt"]);
    expect(statuses()).toEqual(["No bytes arrived.", "Saved to the inbox", "Saved to the inbox"]);
    expect(summary()).toBe("Done. 2 saved, 1 not saved.");
    // No filters, search, or group headers for three files.
    expect(screen.queryByTestId("import-search-input")).toBeNull();
    expect(screen.queryByTestId("import-filter-all-button")).toBeNull();
    expect(screen.queryByTestId("import-group-failed-toggle")).toBeNull();
    expect(requests(api)[1].bytes.length).toBe(0);
  });

  it("saves into the chosen course", async () => {
    const { api } = setup();
    await screen.findByRole("option", { name: "INFO 5940" });
    fireEvent.change(screen.getByTestId("import-course-select"), { target: { value: INFO.id } });
    drop([file("syllabus.txt")]);
    await done();
    expect(statuses()).toEqual(["Saved to INFO 5940"]);
    expect(requests(api)[0].course).toEqual(INFO);
  });

  it("says where a file the library already had is", async () => {
    setup({
      save: vi.fn(() => ok(stored("old", null))),
      readDocument: vi.fn((courseId: string) =>
        courseId === INFO.id ? ok({} as StoredDocument) : notFound<StoredDocument>(),
      ),
    });
    drop([file("week3.pdf")]);
    await done();
    expect(statuses()).toEqual(["Already in INFO 5940"]);
    expect(summary()).toBe("Done. 0 saved, 1 already saved.");
  });

  it("names a new course before importing into it, then chooses it", async () => {
    let courses: Course[] = [];
    const { api } = setup({ listCourses: vi.fn(() => ok(courses)) });
    fireEvent.change(screen.getByTestId("import-course-select"), { target: { value: "__new__" } });
    const choose = screen.getByTestId("import-choose-button") as HTMLButtonElement;
    expect(choose.disabled).toBe(true);
    expect(screen.getByText("Name the new course first.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("import-new-course-input"), {
      target: { value: "INFO 6000" },
    });
    expect(choose.disabled).toBe(false);
    courses = [{ id: "info-6000", title: "INFO 6000" }];
    drop([file("intro.txt")]);
    await done();
    expect(requests(api)[0].course).toEqual({ id: "info-6000", title: "INFO 6000" });
    expect(statuses()).toEqual(["Saved to INFO 6000"]);
    await waitFor(() =>
      expect((screen.getByTestId("import-course-select") as HTMLSelectElement).value).toBe(
        "info-6000",
      ),
    );
  });

  it("saves a picked file with its remembered identity", async () => {
    const handle: PickedHandle & { entry: string } = {
      entry: "a",
      name: "week3.pdf",
      getFile: async () => file("week3.pdf", "week three"),
      isSameEntry: async (other) => (other as typeof handle).entry === "a",
    };
    const api = stubApi();
    const queue = createImportQueue(
      api,
      createImportMemory(memoryStore([{ importIdentity: "remembered-1", handle }])),
    );
    render(<Import api={api} queue={queue} pickFiles={async () => [{ ...handle }]} />);
    fireEvent.click(screen.getByTestId("import-choose-button"));
    await done();
    expect(requests(api)[0].place).toEqual({
      kind: "local",
      importIdentity: "remembered-1",
      displayName: "week3.pdf",
    });
  });

  it("keeps the results when the student leaves the screen and comes back", async () => {
    const { api, queue, view } = setup();
    drop([file("a.txt")]);
    await done();
    view.unmount();
    render(<Import api={api} queue={queue} pickFiles={null} />);
    expect(names()).toEqual(["a.txt"]);
    fireEvent.click(screen.getByTestId("import-clear-button"));
    await waitFor(() => expect(screen.queryByTestId("import-results-toggle")).toBeNull());
  });
});

describe("a large import", () => {
  function manyFiles(count: number) {
    return Array.from({ length: count }, (_, index) => file(`Lecture ${index + 1}.pdf`));
  }

  it("groups results, filters them, and searches by name", async () => {
    let call = 0;
    setup({
      save: vi.fn(() => {
        call += 1;
        return call <= 2
          ? ok<SaveResult>({ stored: false, reason: "No bytes arrived." })
          : ok(stored(`doc-${call}`));
      }),
    });
    drop(manyFiles(30));
    await done();
    expect(summary()).toBe("Done. 28 saved, 2 not saved.");

    // Under "All": each group shows a few rows and a "Show all" link.
    expect(screen.getByTestId("import-filter-all-button").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByTestId("import-group-failed-toggle").textContent).toBe("Not saved 2");
    expect(screen.getByTestId("import-group-saved-toggle").textContent).toBe("Saved 28");
    expect(screen.getAllByTestId("import-result-row")).toHaveLength(2 + 5);
    expect(screen.queryByTestId("import-filter-waiting-button")).toBeNull();

    // "Show all" opens that group's filter, 50 rows a page.
    fireEvent.click(screen.getByTestId("import-show-all-button"));
    expect(screen.getByTestId("import-filter-saved-button").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getAllByTestId("import-result-row")).toHaveLength(28);

    // Search narrows the list and the counts.
    fireEvent.change(screen.getByTestId("import-search-input"), {
      target: { value: "lecture 2" },
    });
    // "Lecture 2" and "Lecture 20" to "Lecture 29"; "Lecture 2" was not saved.
    expect(names().every((name) => name?.toLowerCase().includes("lecture 2"))).toBe(true);
    expect(names()).toHaveLength(10);
    expect(screen.getByTestId("import-filter-all-button").textContent).toBe("All 11");
    expect(screen.getByTestId("import-filter-saved-button").textContent).toBe("Saved 10");

    fireEvent.change(screen.getByTestId("import-search-input"), { target: { value: "zzz" } });
    expect(screen.getByText(/No files match “zzz”/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("import-clear-search-button"));
    expect((screen.getByTestId("import-search-input") as HTMLInputElement).value).toBe("");
  });

  it("shows 50 more rows in one filter, and fewer again (rule 20)", async () => {
    setup();
    drop(manyFiles(60));
    await done();
    fireEvent.click(screen.getByTestId("import-filter-saved-button"));
    expect(screen.getAllByTestId("import-result-row")).toHaveLength(50);
    expect(screen.queryByTestId("import-show-fewer-button")).toBeNull();
    fireEvent.click(screen.getByTestId("import-show-more-button"));
    expect(screen.getAllByTestId("import-result-row")).toHaveLength(60);
    expect(screen.queryByTestId("import-show-more-button")).toBeNull();
    fireEvent.click(screen.getByTestId("import-show-fewer-button"));
    expect(screen.getAllByTestId("import-result-row")).toHaveLength(50);
  });

  it("opens and closes groups and the whole list", async () => {
    setup();
    drop(manyFiles(12));
    await done();
    const toggle = screen.getByTestId("import-group-saved-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryAllByTestId("import-result-row")).toHaveLength(0);

    fireEvent.click(screen.getByTestId("import-results-toggle"));
    expect(screen.queryByTestId("import-search-input")).toBeNull();
    expect(screen.getByTestId("import-summary-text").textContent).toBe("Done. 12 saved.");
  });

  it("stops, then sends the files that were not sent with Try all again", async () => {
    let release: () => void = () => {};
    let gate = new Promise<void>((resolve) => (release = resolve));
    let id = 0;
    setup({
      save: vi.fn(async () => {
        await gate;
        id += 1;
        return { kind: "ok", value: stored(`doc-${id}`) } as ApiResult<SaveResult>;
      }),
    });
    drop(manyFiles(12));
    await waitFor(() => expect(summary()).toBe("Saving 0 of 12…"));
    fireEvent.click(screen.getByTestId("import-stop-button"));
    release();
    await done();
    expect(summary()).toBe("Done. 4 saved, 8 not saved.");
    expect(statuses()[0]).toBe("Not sent. You stopped the import.");

    gate = Promise.resolve();
    fireEvent.click(screen.getByTestId("import-try-all-button"));
    await waitFor(() => expect(summary()).toBe("Done. 12 saved."));
  });
});
