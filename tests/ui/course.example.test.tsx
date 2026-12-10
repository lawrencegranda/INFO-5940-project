// @vitest-environment happy-dom
// Step 7: course list, one course's files, word search, and one document with
// its original, versions, and notices. Screen rules 2, 3, 5, 8, and 9.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApiResult,
  Course,
  DocumentJob,
  LibraryJob,
  StoredDocument,
  StoredVersion,
} from "../../src/ui/api.ts";
import {
  courseRoute,
  Courses,
  forgetCourseViews,
  type CoursesApi,
} from "../../src/ui/screens/Course.tsx";

afterEach(() => {
  cleanup();
  forgetCourseViews();
});

const INFO: Course = { id: "info-5940", title: "INFO 5940" };
const HIST: Course = { id: "hist-2000", title: "HIST 2000" };

const bytes = (text: string) => new TextEncoder().encode(text);

function job(overrides: Partial<DocumentJob> = {}): DocumentJob {
  return { id: "job-1", kind: "text-read", status: "succeeded", message: null, attempts: 1, ...overrides };
}

function doc(overrides: Partial<StoredDocument> = {}): StoredDocument {
  return {
    id: "doc-1",
    courseId: INFO.id,
    title: INFO.title,
    documentTitle: "Syllabus",
    folder: "",
    tags: [],
    authorityNote: "",
    revision: 1,
    currentVersionId: "v1",
    firstSaved: "2026-09-01",
    lastConfirmed: null,
    notices: [],
    places: [],
    jobs: [job()],
    ...overrides,
  };
}

function version(id: string, firstSaved: string, current: boolean): StoredVersion {
  return { id, firstSaved, lastConfirmed: firstSaved, current };
}

function ok<T>(value: T): Promise<ApiResult<T>> {
  return Promise.resolve({ kind: "ok", value });
}

const notFound = <T,>(): Promise<ApiResult<T>> => Promise.resolve({ kind: "not-found" });

function stubApi(overrides: Partial<CoursesApi> = {}): CoursesApi {
  return {
    listCourses: vi.fn(() => ok([HIST, INFO])),
    listCourseDocuments: vi.fn(() => ok([doc()])),
    search: vi.fn(() => ok([])),
    readDocument: vi.fn(() => ok(doc())),
    readHistory: vi.fn(() => ok([version("v1", "2026-09-01", true)])),
    readOriginal: vi.fn(() => ok(bytes("Office hours move to Thursday."))),
    retryJob: vi.fn(() => ok({} as LibraryJob)),
    ...overrides,
  };
}

function openDocument(api: CoursesApi, courseId = INFO.id, documentId = "doc-1") {
  return render(
    <Courses api={api} route={{ kind: "document", courseId, documentId }} focusHeading={false} pollMs={0} />,
  );
}

function openCourse(api: CoursesApi, courseId = INFO.id) {
  return render(
    <Courses api={api} route={{ kind: "course", courseId }} focusHeading={false} pollMs={0} />,
  );
}

describe("course routes", () => {
  it("reads the course and document ids from the hash", () => {
    expect(courseRoute("#/courses")).toEqual({ kind: "list" });
    expect(courseRoute("#/courses/info-5940")).toEqual({ kind: "course", courseId: "info-5940" });
    expect(courseRoute("#/courses/INFO%205940%2Ffall/documents/d%201")).toEqual({
      kind: "document",
      courseId: "INFO 5940/fall",
      documentId: "d 1",
    });
    expect(courseRoute("#/courses/%E0%A4%A")).toEqual({ kind: "course", courseId: "%E0%A4%A" });
  });
});

describe("one document", () => {
  it("shows only Not in this course for another course's document (rule 5)", async () => {
    const api = stubApi({
      readDocument: vi.fn(() => notFound<StoredDocument>()),
      readHistory: vi.fn(() => notFound<StoredVersion[]>()),
    });
    openDocument(api, HIST.id);
    expect(await screen.findByTestId("document-heading")).toHaveProperty(
      "textContent",
      "Not in this course",
    );
    expect(screen.queryByText("Syllabus")).toBeNull();
    expect(screen.queryByTestId("document-dates-text")).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByTitle(/Original of/)).toBeNull();
    expect(api.readOriginal).not.toHaveBeenCalled();
  });

  it("shows a PDF original in a frame", async () => {
    const api = stubApi({ readOriginal: vi.fn(() => ok(bytes("%PDF-1.7\n1 0 obj"))) });
    openDocument(api);
    const frame = await screen.findByTestId("document-original-pdf");
    expect(frame.getAttribute("src")).toMatch(/^blob:/);
    expect(frame.getAttribute("title")).toBe("Original of Syllabus");
  });

  it("shows an HTML original in a sandbox with scripts off (rule 8)", async () => {
    const page = "<!doctype html><h1>Assignments</h1><script>parent.hacked = true</script>";
    const api = stubApi({ readOriginal: vi.fn(() => ok(bytes(page))) });
    openDocument(api);
    const frame = await screen.findByTestId("document-original-html");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("<h1>Assignments</h1>");
    expect(frame.getAttribute("srcdoc")).toContain("Content-Security-Policy");
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });

  it("shows a text original as text", async () => {
    openDocument(stubApi());
    expect((await screen.findByTestId("document-original-text")).textContent).toBe(
      "Office hours move to Thursday.",
    );
  });

  it("offers a download for a file the page cannot show", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    openDocument(stubApi({ readOriginal: vi.fn(() => ok(png)) }));
    expect((await screen.findByTestId("document-original-download")).textContent).toContain(
      "This is a PNG image. Download it to open it.",
    );
    const link = await screen.findByTestId("document-download-link");
    await waitFor(() => expect(link.getAttribute("href")).toMatch(/^blob:/));
    expect(link.getAttribute("download")).toBe("Syllabus");
  });

  it("shows a same-document notice with a disabled Split button (rule 9)", async () => {
    const message =
      "This file matches an older saved file. The newer copy is current, and the older copy is still here.";
    openDocument(
      stubApi({ readDocument: vi.fn(() => ok(doc({ notices: [{ kind: "same-document", message }] }))) }),
    );
    const notice = await screen.findByTestId("document-notice-same-document");
    expect(notice.textContent).toContain(message);
    const split = within(notice).getByRole("button", { name: "Split" }) as HTMLButtonElement;
    expect(split.disabled).toBe(true);
    const hint = document.getElementById(split.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Not available yet");
  });

  it("shows a not-combined notice without Split", async () => {
    const message =
      "These files share many words, and there is no usable similarity score. They were not combined.";
    openDocument(
      stubApi({
        readDocument: vi.fn(() => ok(doc({ notices: [{ kind: "same-document-flag", message }] }))),
      }),
    );
    const notice = await screen.findByTestId("document-notice-same-document-flag");
    expect(notice.textContent).toContain(message);
    expect(within(notice).queryByRole("button")).toBeNull();
  });

  it("lists versions newest first and opens an older one", async () => {
    const readOriginal = vi.fn((_course: string, _document: string, versionId: string) =>
      ok(bytes(`copy ${versionId}`)),
    );
    const api = stubApi({
      readDocument: vi.fn(() =>
        ok(doc({ firstSaved: "2026-09-01", lastConfirmed: "2026-10-03", currentVersionId: "v2" })),
      ),
      readHistory: vi.fn(() =>
        ok([version("v1", "2026-08-20", false), version("v2", "2026-09-01", true)]),
      ),
      readOriginal,
    });
    openDocument(api);
    expect((await screen.findByTestId("document-original-text")).textContent).toBe("copy v2");
    expect(screen.getByTestId("document-dates-text").textContent).toBe(
      "Saved Sep 1, 2026Saved again Oct 3, 2026",
    );
    const rows = screen.getAllByTestId("document-version-button");
    expect(rows.map((row) => row.textContent)).toEqual(["Sep 1, 2026Current", "Aug 20, 2026Older copy"]);
    fireEvent.click(rows[1]);
    await waitFor(() =>
      expect(screen.getByTestId("document-original-text").textContent).toBe("copy v1"),
    );
    expect(screen.getByRole("heading", { name: "Original from Aug 20, 2026" })).toBeTruthy();
    expect(readOriginal).toHaveBeenLastCalledWith(INFO.id, "doc-1", "v1");
  });

  it("shows the job label and its reason, and names the file from its place", async () => {
    openDocument(
      stubApi({
        readDocument: vi.fn(() =>
          ok(
            doc({
              documentTitle: "",
              places: [{ kind: "local", label: "Week 3 notes.pdf" }],
              jobs: [job({ status: "failed", message: "The PDF has no pages." })],
            }),
          ),
        ),
      }),
    );
    expect((await screen.findByTestId("document-heading")).textContent).toBe("Week 3 notes.pdf");
    expect(screen.getByTestId("document-job-text-read-status-text").textContent).toBe("Couldn't read");
    expect(screen.getByTestId("document-job-text-read-reason-text").textContent).toBe(
      "The PDF has no pages.",
    );
    expect(screen.getByTestId("document-place-text").textContent).toBe("Week 3 notes.pdf");
  });

  it("says when the library is not answering, and tries again", async () => {
    const readDocument = vi
      .fn<CoursesApi["readDocument"]>()
      .mockResolvedValueOnce({ kind: "error", message: "The library is not answering." })
      .mockResolvedValue({ kind: "ok", value: doc() });
    openDocument(stubApi({ readDocument }));
    const problem = await screen.findByTestId("document-load-problem");
    expect(problem.textContent).toContain("The library is not answering.");
    fireEvent.click(within(problem).getByRole("button", { name: "Try again" }));
    expect((await screen.findByTestId("document-heading")).textContent).toBe("Syllabus");
  });
});

describe("one course", () => {
  it("says a course the library does not have is not found", async () => {
    openCourse(stubApi({ listCourseDocuments: vi.fn(() => notFound<StoredDocument[]>()) }), "nope");
    expect((await screen.findByTestId("course-heading")).textContent).toBe("Course not found");
  });

  it("groups files by folder, with files outside a folder last", async () => {
    const api = stubApi({
      listCourseDocuments: vi.fn(() =>
        ok([
          doc({ id: "a", documentTitle: "Lecture 10", folder: "Week 2" }),
          doc({ id: "b", documentTitle: "Lecture 9", folder: "Week 2" }),
          doc({ id: "c", documentTitle: "Course site", folder: "" }),
          doc({ id: "d", documentTitle: "Lab 1", folder: "Week 1" }),
        ]),
      ),
    });
    openCourse(api);
    expect((await screen.findByTestId("course-heading")).textContent).toBe("INFO 5940");
    expect(screen.getByTestId("course-file-count-text").textContent).toBe("4 files");
    expect(screen.getAllByTestId("course-folder-toggle").map((toggle) => toggle.textContent)).toEqual([
      "Week 1 1",
      "Week 2 2",
      "No folder 1",
    ]);
    const links = screen.getAllByTestId("course-document-link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#/courses/info-5940/documents/d",
      "#/courses/info-5940/documents/b",
      "#/courses/info-5940/documents/a",
      "#/courses/info-5940/documents/c",
    ]);
  });

  it("shows status as text and an icon, and filters the files that couldn't be read", async () => {
    const api = stubApi({
      listCourseDocuments: vi.fn(() =>
        ok([
          doc({ id: "a", documentTitle: "Fine" }),
          doc({ id: "b", documentTitle: "Broken", jobs: [job({ status: "failed" })] }),
          doc({ id: "c", documentTitle: "Busy", jobs: [job({ status: "pending" })] }),
        ]),
      ),
    });
    openCourse(api);
    await screen.findByTestId("course-heading");
    expect(screen.getAllByTestId("course-document-status-text").map((item) => item.textContent)).toEqual([
      "Couldn't read",
      "Waiting",
    ]);
    fireEvent.click(screen.getByTestId("course-filter-attention-button"));
    expect(screen.getAllByTestId("course-document-link").map((link) => link.textContent)).toEqual([
      expect.stringContaining("Broken"),
    ]);
  });

  it("searches names and read text, with a snippet for text matches", async () => {
    const search = vi.fn(() =>
      ok([{ documentId: "b", text: "Bring a calculator to the midterm on Friday." }]),
    );
    const api = stubApi({
      listCourseDocuments: vi.fn(() =>
        ok([
          doc({ id: "a", documentTitle: "Midterm review" }),
          doc({ id: "b", documentTitle: "Announcements" }),
          doc({ id: "c", documentTitle: "Lab 2" }),
          doc({ id: "d", documentTitle: "Scan", jobs: [job({ status: "unsupported" })] }),
        ]),
      ),
      search,
    });
    openCourse(api);
    fireEvent.change(await screen.findByTestId("course-search-input"), {
      target: { value: "Midterm" },
    });
    fireEvent.submit(screen.getByRole("search"));
    expect((await screen.findByTestId("course-match-count-text")).textContent).toBe("2 matches");
    expect(search).toHaveBeenCalledWith(INFO.id, "midterm");
    const links = screen.getAllByTestId("course-document-link");
    expect(links[0].textContent).toContain("Midterm review");
    expect(links[1].textContent).toContain("Announcements");
    const snippetText = screen.getByTestId("course-snippet-text");
    expect(snippetText.textContent).toBe("Bring a calculator to the midterm on Friday.");
    expect(snippetText.querySelector("b")?.textContent).toBe("midterm");
    expect(screen.getByTestId("course-search-note-text").textContent).toBe(
      "1 file has no readable text yet, so only its name was searched.",
    );
    fireEvent.click(screen.getAllByTestId("course-clear-search-button")[0]);
    expect(await screen.findAllByTestId("course-document-link")).toHaveLength(4);
  });

  it("keeps the search when the student comes back to the course", async () => {
    const api = stubApi({ search: vi.fn(() => ok([])) });
    const first = openCourse(api);
    fireEvent.change(await screen.findByTestId("course-search-input"), { target: { value: "zebra" } });
    fireEvent.submit(screen.getByRole("search"));
    await screen.findByTestId("course-no-match-text");
    first.unmount();
    openCourse(api);
    expect(((await screen.findByTestId("course-search-input")) as HTMLInputElement).value).toBe("zebra");
  });

  it("explains a search with no English letters or numbers", async () => {
    const api = stubApi();
    openCourse(api);
    fireEvent.change(await screen.findByTestId("course-search-input"), { target: { value: "期中" } });
    fireEvent.submit(screen.getByRole("search"));
    expect((await screen.findByTestId("course-search-words-text")).textContent).toContain(
      "Search finds English letters and numbers only for now.",
    );
    expect(api.search).not.toHaveBeenCalled();
  });

  it("shows an empty course with a way to add files", async () => {
    openCourse(stubApi({ listCourseDocuments: vi.fn(() => ok([])) }));
    expect((await screen.findByTestId("course-empty-region")).textContent).toContain(
      "No files in this course yet",
    );
  });
});

describe("course list", () => {
  it("links each course", async () => {
    render(<Courses api={stubApi()} route={{ kind: "list" }} focusHeading={false} />);
    const links = await screen.findAllByTestId("course-link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["HIST 2000", "#/courses/hist-2000"],
      ["INFO 5940", "#/courses/info-5940"],
    ]);
  });
});
