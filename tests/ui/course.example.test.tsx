// @vitest-environment happy-dom
// Step 7: the course pages built around assignments and exams (mockup 5.1).
// The Courses home, one course, the check page, the files page, and the saved
// file page. Screen rules 5, 8, 9, and 14 to 22, with a stubbed library.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { precedenceView } from "../../src/library/knowledge/precedence.ts";
import type {
  ApiResult,
  Course,
  CourseConflicts,
  DocumentJob,
  LibraryJob,
  SearchResult,
  StoredDocument,
  StoredFact,
  StoredVersion,
} from "../../src/ui/api.ts";
import {
  courseRoute,
  Courses,
  forgetCourseViews,
  type CourseRoute,
  type CoursesApi,
} from "../../src/ui/screens/Course.tsx";

// Dates this year are shown without the year (Step 12f), so the tests fix
// "today" to the fixtures' year. Only Date is faked; timers stay real.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T12:00:00") });
});
afterEach(() => {
  vi.useRealTimers();
});
afterEach(() => {
  cleanup();
  forgetCourseViews();
  // Course colours are kept in local storage; each test starts without them.
  localStorage.clear();
});

// Thursday.
const TODAY = "2026-12-10";

const INFO: Course = { id: "info-5940", title: "INFO 5940 Applied Generative AI" };
const HIST: Course = { id: "hist-2000", title: "HIST 2000 Modern Europe" };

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
    places: [{ kind: "web", label: "https://canvas.cornell.edu/courses/1/files/syllabus.pdf" }],
    jobs: [job()],
    ...overrides,
  };
}

function version(
  id: string,
  firstSaved: string,
  current: boolean,
  textStatus: string | null = null,
): StoredVersion {
  return { id, firstSaved, lastConfirmed: firstSaved, current, textStatus };
}

let factId = 0;
function fact(subject: string, value: string, documentId: string, quote: string, courseId = INFO.id): StoredFact {
  factId += 1;
  return {
    id: `fact-${String(factId).padStart(3, "0")}`,
    courseId,
    subject,
    value,
    role: "unknown",
    source: { documentId, versionId: "v1", passage: 0 },
    capturedAt: "2026-12-03",
    quote,
    label: "",
    origin: "rule",
  };
}

// The library's own precedence rules, so the stub answers like the route.
function conflicts(
  courseId: string,
  facts: StoredFact[],
  notBuilt: string[] = [],
  factsBuilding: string[] = [],
): CourseConflicts {
  return {
    courseId,
    results: precedenceView(courseId, facts),
    notBuilt: notBuilt.map((documentId) => ({ documentId, versionId: "v1" })),
    factsBuilding,
  };
}

const SYLLABUS = doc();
const ED_POST = doc({
  id: "ed-a4",
  documentTitle: "Assignment 4 extension",
  firstSaved: "2026-12-08",
  places: [{ kind: "web", label: "https://edstem.org/us/courses/6/discussion/4417" }],
});
const ASSIGNMENTS = doc({
  id: "assignments",
  documentTitle: "Assignments",
  firstSaved: "2026-12-09",
  places: [{ kind: "web", label: "https://canvas.cornell.edu/courses/1/assignments" }],
});
const SLIDES = doc({
  id: "w14",
  documentTitle: "",
  firstSaved: "2026-12-07",
  places: [{ kind: "local", label: "Week 14 slides.pdf" }],
});

const INFO_DOCS = [SYLLABUS, ED_POST, ASSIGNMENTS, SLIDES];
const A4_SYLLABUS = "Assignment 4: Agents. Due Wednesday, December 16 at 11:59 pm.";
const INFO_FACTS = [
  fact("assignment-4:deadline", "2026-12-16", "doc-1", A4_SYLLABUS),
  fact("assignment-4:deadline", "2026-12-16", "assignments", "Assignment 4: due December 16."),
  fact("assignment-4:deadline", "2026-12-18", "ed-a4", "Assignment 4 is now due Friday, December 18."),
  fact("final-project:deadline", "2026-12-18", "doc-1", "Final project due Friday, December 18."),
  fact("final-project:deadline", "2026-12-18", "assignments", "Final project: due December 18."),
  fact("project-check-in:deadline", "2026-12-10", "assignments", "Project check-in: due December 10."),
  fact("quiz-5:exam-date", "2026-12-11", "w14", "Quiz 5 moved to Friday, December 11."),
  fact("final-exam:exam-date", "2026-12-17", "doc-1", "Final exam: December 17, Barton Hall 200."),
  fact("final-exam:exam-place", "Barton Hall 200", "doc-1", "Final exam: December 17, Barton Hall 200."),
  fact("assignment-2:deadline", "2026-11-22", "assignments", "Assignment 2: due November 22."),
];

const HIST_DOCS = [doc({ id: "h1", courseId: HIST.id, documentTitle: "Essay prompt", places: [{ kind: "local", label: "Essay prompt.pdf" }] })];
const HIST_FACTS = [fact("final-essay:deadline", "2027-01-08", "h1", "Final essay due January 8.", HIST.id)];

function ok<T>(value: T): Promise<ApiResult<T>> {
  return Promise.resolve({ kind: "ok", value });
}

const notFound = <T,>(): Promise<ApiResult<T>> => Promise.resolve({ kind: "not-found" });

function stubApi(overrides: Partial<CoursesApi> = {}): CoursesApi {
  return {
    listCourses: vi.fn(() => ok([INFO, HIST])),
    listCourseDocuments: vi.fn((courseId: string) =>
      courseId === INFO.id ? ok(INFO_DOCS) : courseId === HIST.id ? ok(HIST_DOCS) : notFound<StoredDocument[]>(),
    ),
    readConflicts: vi.fn((courseId: string) =>
      courseId === INFO.id
        ? ok(conflicts(INFO.id, INFO_FACTS))
        : courseId === HIST.id
          ? ok(conflicts(HIST.id, HIST_FACTS))
          : notFound<CourseConflicts>(),
    ),
    searchText: vi.fn(() => ok(textHits())),
    editMetadata: vi.fn(() => Promise.resolve<ApiResult<never>>({ kind: "error", message: "Not stubbed." })),
    readDocument: vi.fn(() => ok(doc())),
    readHistory: vi.fn(() => ok([version("v1", "2026-09-01", true)])),
    readOriginal: vi.fn(() => ok(bytes("Office hours move to Thursday."))),
    retryJob: vi.fn(() => ok({} as LibraryJob)),
    readMergeCandidates: vi.fn(() => ok({ candidates: [] })),
    mergeDocument: vi.fn(() => ok({ merged: true as const, documentId: "doc-1" })),
    dismissNotice: vi.fn(() => ok({ dismissed: true })),
    readDocumentPassages: vi.fn(async () =>
      ok({ items: [], totalPassages: 0, nextOffset: null, textReadId: null, reason: null }),
    ),
    ...overrides,
  };
}

// A `/hits` answer: each pair is a document id and its passage preview.
function textHits(...hits: Array<[string, string]>): SearchResult {
  return {
    status: "ok",
    mode: "keyword",
    items: hits.map(([documentId, preview], index) => ({
      ref: { courseId: INFO.id, documentId, versionId: "v1", textReadId: "r1", passageId: `p${index}` },
      title: "",
      preview,
      location: { kind: "page", page: 1 },
      firstSaved: "2026-09-01",
      lastConfirmed: "2026-09-01",
    })),
  };
}

function open(api: CoursesApi, route: CourseRoute, pollMs = 0) {
  return render(<Courses api={api} route={route} focusHeading={false} pollMs={pollMs} today={TODAY} />);
}

const openDocument = (api: CoursesApi, courseId = INFO.id, documentId = "doc-1", item: string | null = null) =>
  open(api, { kind: "document", courseId, documentId, item });

describe("course routes", () => {
  it("reads every course page and its ids from the hash", () => {
    expect(courseRoute("#/courses")).toEqual({ kind: "home" });
    expect(courseRoute("#/courses/info-5940")).toEqual({ kind: "course", courseId: "info-5940" });
    expect(courseRoute("#/courses/info-5940/items/assignment-4")).toEqual({
      kind: "item",
      courseId: "info-5940",
      item: "assignment-4",
    });
    expect(courseRoute("#/courses/info-5940/files")).toEqual({ kind: "files", courseId: "info-5940" });
    expect(courseRoute("#/courses/INFO%205940%2Ffall/documents/d%201?item=assignment-4")).toEqual({
      kind: "document",
      courseId: "INFO 5940/fall",
      documentId: "d 1",
      item: "assignment-4",
    });
    expect(courseRoute("#/courses/%E0%A4%A")).toEqual({ kind: "course", courseId: "%E0%A4%A" });
  });
});

describe("Courses home (rule 17)", () => {
  it("shows this week across every course, by day, naming each item's course", async () => {
    open(stubApi(), { kind: "home" });
    const rows = await screen.findAllByTestId("agenda-row-link");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Project check-inINFO 5940DueIn Canvas",
      "Quiz 5INFO 5940ExamIn an imported file",
    ]);
    const today = screen.getByRole("region", { name: "Thursday, December 10" });
    expect(within(today).getByRole("heading", { name: "Today" })).toBeTruthy();
    expect(rows[0].getAttribute("href")).toBe("#/courses/info-5940/items/project-check-in");
    expect(screen.getByTestId("week-this-button").getAttribute("aria-pressed")).toBe("true");
  });

  it("lists items whose files differ first, and marks their rows (rule 18)", async () => {
    open(stubApi(), { kind: "home" });
    const differing = await screen.findAllByTestId("differing-link");
    expect(differing.map((link) => link.textContent)).toEqual([
      "INFO 5940, Assignment 4: your files give 2 datesWed, Dec 16 or Fri, Dec 18Compare files",
    ]);
    fireEvent.click(screen.getByTestId("week-next-button"));
    const rows = screen.getAllByTestId("agenda-row-link").map((row) => row.textContent);
    expect(rows).toContain("Assignment 4INFO 5940Due, but your files differIn Canvas");
    expect(rows).toContain("Assignment 4INFO 5940Due, but your files differIn Ed");
    expect(rows).toContain("Final examINFO 5940ExamBarton Hall 200In Canvas");
  });

  it("puts dates after next week under Later, with the year when it is not this year", async () => {
    open(stubApi(), { kind: "home" });
    fireEvent.click(await screen.findByTestId("week-later-button"));
    const rows = screen.getAllByTestId("agenda-row-link");
    expect(rows.map((row) => row.textContent)).toEqual(["Final essayHIST 2000DueIn an imported file"]);
    expect(screen.getByText("Fri, Jan 8, 2027")).toBeTruthy();
  });

  it("lists the courses in the side panel, each with its colour and file count (rule 16)", async () => {
    open(stubApi(), { kind: "home" });
    const links = await screen.findAllByTestId("course-link");
    expect(links.map((link) => link.textContent)).toEqual([
      "INFO 5940 Applied Generative AI4 files",
      "HIST 2000 Modern Europe1 file",
    ]);
    expect(links[0].getAttribute("style")).toContain("--course-1");
    expect(links[1].getAttribute("style")).toContain("--course-2");
  });

  it("links the next item when a week has nothing due", async () => {
    const api = stubApi({
      listCourses: vi.fn(() => ok([HIST])),
    });
    open(api, { kind: "home" });
    const empty = await screen.findByTestId("coming-up-empty-tab");
    expect(empty.textContent).toBe(
      "Nothing due this week in any courseNext is Final essay in HIST 2000 on Friday, January 8, 2027.",
    );
    expect(screen.getByTestId("coming-up-next-link").getAttribute("href")).toBe(
      "#/courses/hist-2000/items/final-essay",
    );
  });

  it("says no course has files yet, with a way to create courses or import", async () => {
    open(stubApi({ listCourses: vi.fn(() => ok([])) }), { kind: "home" });
    expect((await screen.findByTestId("courses-empty")).textContent).toContain("No courses yet");
    expect(screen.getByRole("button", { name: "Create courses" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Import files" }).getAttribute("href")).toBe("#/import");
  });

  it("creates multiple empty courses at once from the modal", async () => {
    const stored: Course[] = [INFO];
    const createCourses = vi.fn(async (entries: ReadonlyArray<{ id?: string; title: string }>) => {
      const created = entries.map((entry, idx) => ({
        id: `new-${idx + 1}`,
        title: entry.title,
      }));
      stored.push(...created);
      return { kind: "ok" as const, value: { created, courses: [...stored] } };
    });
    const api = stubApi({
      listCourses: vi.fn(() => ok([...stored])),
      readConflicts: vi.fn((courseId: string) =>
        courseId === INFO.id ? ok(conflicts(INFO.id, INFO_FACTS)) : ok(conflicts(courseId, [])),
      ),
      listCourseDocuments: vi.fn((courseId: string) =>
        courseId === INFO.id ? ok(INFO_DOCS) : ok([]),
      ),
      createCourses,
    });
    const onCoursesChanged = vi.fn();
    render(
      <Courses api={api} route={{ kind: "home" }} focusHeading={false} onCoursesChanged={onCoursesChanged} />,
    );
    fireEvent.click(await screen.findByTestId("create-courses-button"));
    const modal = await screen.findByTestId("create-courses-modal");
    expect(modal).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Course 1 name"), {
      target: { value: "CS 4780: Machine Learning" },
    });
    fireEvent.change(screen.getByLabelText("Course 2 name"), {
      target: { value: INFO.title },
    });
    expect(modal.textContent).toContain("Already in your courses");

    fireEvent.click(screen.getByTestId("add-course-row"));
    fireEvent.change(screen.getByLabelText("Course 3 name"), {
      target: { value: "STS 4110: Ethics" },
    });

    fireEvent.click(screen.getByTestId("submit-create-courses"));
    await waitFor(() => {
      expect(createCourses).toHaveBeenCalledWith([
        { title: "CS 4780: Machine Learning" },
        { title: "STS 4110: Ethics" },
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByTestId("create-courses-modal")).toBeNull();
    });
    expect(onCoursesChanged).toHaveBeenCalledWith(stored);
    expect(await screen.findByText("CS 4780: Machine Learning")).toBeTruthy();
    expect(screen.getByText("STS 4110: Ethics")).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("create-courses-button"));
    });
  });

  it("splits pasted multiline courses, keeps errors inline, and traps focus", async () => {
    const createCourses = vi.fn(async () => ({
      kind: "error" as const,
      message: "The library could not save the courses.",
    }));
    const api = stubApi({
      listCourses: vi.fn(() => ok([])),
      createCourses,
    });
    open(api, { kind: "home" });
    const trigger = await screen.findByTestId("create-courses-button");
    fireEvent.click(trigger);

    const row1 = screen.getByLabelText("Course 1 name") as HTMLInputElement;
    fireEvent.paste(row1, {
      clipboardData: { getData: () => "INFO 5940\rCS 4780\r\nSTS 4110" },
    });
    expect((screen.getByLabelText("Course 1 name") as HTMLInputElement).value).toBe("INFO 5940");
    expect((screen.getByLabelText("Course 2 name") as HTMLInputElement).value).toBe("CS 4780");
    expect((screen.getByLabelText("Course 3 name") as HTMLInputElement).value).toBe("STS 4110");

    // Failed save shows error and keeps entered rows.
    fireEvent.click(screen.getByTestId("submit-create-courses"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The library could not save the courses.",
    );
    expect((screen.getByLabelText("Course 1 name") as HTMLInputElement).value).toBe("INFO 5940");

    // Tab containment wraps from last button back to first button inside modal.
    const submitBtn = screen.getByTestId("submit-create-courses");
    submitBtn.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));

    // Escape closes modal and restores focus to trigger.
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("create-courses-modal")).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it("says which course's dates could not be read, and keeps the others", async () => {
    const api = stubApi({
      readConflicts: vi.fn((courseId: string) =>
        courseId === HIST.id
          ? Promise.resolve<ApiResult<CourseConflicts>>({ kind: "error", message: "The library is not answering." })
          : ok(conflicts(INFO.id, INFO_FACTS)),
      ),
    });
    open(api, { kind: "home" });
    expect((await screen.findByTestId("courses-course-problem")).textContent).toContain(
      "Couldn't read the dates for HIST 2000. The library is not answering.",
    );
    expect(screen.getAllByTestId("agenda-row-link").length).toBe(2);
  });

  it("says files are still being checked for dates", async () => {
    const api = stubApi({
      listCourses: vi.fn(() => ok([HIST])),
      readConflicts: vi.fn(() => ok(conflicts(HIST.id, [], ["h1"], ["h1"]))),
    });
    open(api, { kind: "home" });
    expect((await screen.findByTestId("coming-up-empty")).textContent).toBe(
      "Checking 1 file for deadlines and exam dates.",
    );
    expect(screen.getByTestId("checking-note").textContent).toContain("Still checking 1 file for dates.");
  });

  it("does not keep checking a file whose facts build has settled", async () => {
    const api = stubApi({
      listCourses: vi.fn(() => ok([HIST])),
      readConflicts: vi.fn(() => ok(conflicts(HIST.id, [], ["h1"]))),
    });
    open(api, { kind: "home" });
    expect((await screen.findByTestId("coming-up-empty")).textContent).toBe(
      "No deadlines or exam dates in your saved files yet. Saving each course's syllabus usually helps.",
    );
    expect(screen.queryByTestId("checking-note")).toBeNull();
    expect(screen.getByTestId("dates-not-found-note").textContent).toContain("Dates not found");
  });
});

describe("one course", () => {
  it("shows only Not in this course for a course the library does not have (rule 5)", async () => {
    open(stubApi(), { kind: "course", courseId: "nope" });
    expect((await screen.findByTestId("course-heading")).textContent).toBe("Not in this course");
    expect(screen.queryByTestId("page-rail")).toBeNull();
  });

  it("shows Coming up for this course only, without naming the course on each row", async () => {
    open(stubApi(), { kind: "course", courseId: INFO.id });
    expect((await screen.findByTestId("course-heading")).textContent).toBe(INFO.title);
    expect(screen.getAllByTestId("agenda-row-link").map((row) => row.textContent)).toEqual([
      "Project check-inDueIn Canvas",
      "Quiz 5ExamIn an imported file",
    ]);
    expect(screen.getAllByTestId("differing-link")[0].textContent).toBe(
      "Assignment 4: your files give 2 datesWed, Dec 16 or Fri, Dec 18Compare files",
    );
  });

  it("shows the four newest files and a link to all files in the side panel (rule 22)", async () => {
    open(stubApi(), { kind: "course", courseId: INFO.id });
    const recent = await screen.findAllByTestId("course-recent-link");
    expect(recent.map((link) => link.textContent)).toEqual([
      "AssignmentsCanvas, Dec 9",
      "Assignment 4 extensionEd, Dec 8",
      "Week 14 slides.pdfImported, Dec 7",
      "SyllabusCanvas, Sep 1",
    ]);
    expect(screen.getByTestId("course-all-files-link").textContent).toBe("All 4 files");
  });

  it("shows an empty course with a way to add files", async () => {
    open(stubApi({ listCourseDocuments: vi.fn(() => ok([])) }), { kind: "course", courseId: INFO.id });
    expect((await screen.findByTestId("course-empty")).textContent).toContain("No files in this course yet");
  });

  it("shows past dates newest first in the Past tab and switches back to This week", async () => {
    const withTwoPast = [
      ...INFO_FACTS,
      fact("assignment-1:deadline", "2026-11-15", "doc-1", "Assignment 1 due Nov 15"),
    ];
    open(stubApi({ readConflicts: vi.fn(() => ok(conflicts(INFO.id, withTwoPast))) }), {
      kind: "course",
      courseId: INFO.id,
    });
    const pastTab = await screen.findByTestId("week-past-button");
    expect(pastTab.textContent).toBe("Past 2");
    expect(pastTab.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pastTab);
    expect(pastTab.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByTestId("agenda-row-link").map((row) => row.textContent)).toEqual([
      "Assignment 2DueIn Canvas",
      "Assignment 1DueIn Canvas",
    ]);
    fireEvent.click(screen.getByTestId("week-this-button"));
    expect(pastTab.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("Assignment 2")).toBeNull();
  });

  it("says nothing is due in the past when the Past tab is empty", async () => {
    open(stubApi({ listCourses: vi.fn(() => ok([HIST])) }), { kind: "home" });
    fireEvent.click(await screen.findByTestId("week-past-button"));
    expect((await screen.findByTestId("coming-up-empty-tab")).textContent).toBe(
      "Nothing due in the past in any course",
    );
  });

  it("shows three differing items, then all of them, then three again (rules 18, 20)", async () => {
    const many = ["a", "b", "c", "d"].flatMap((letter, index) => [
      fact(`lab-${index + 1}:deadline`, `2026-12-1${index + 1}`, "doc-1", `Lab ${letter}`),
      fact(`lab-${index + 1}:deadline`, `2026-12-2${index + 1}`, "assignments", `Lab ${letter} moved`),
    ]);
    open(stubApi({ readConflicts: vi.fn(() => ok(conflicts(INFO.id, many))) }), {
      kind: "course",
      courseId: INFO.id,
    });
    expect((await screen.findAllByTestId("differing-link")).length).toBe(3);
    const button = screen.getByTestId("differing-all-button");
    expect(button.textContent).toBe("Show all 4 items with different dates");
    fireEvent.click(button);
    expect(screen.getAllByTestId("differing-link").length).toBe(4);
    expect(button.textContent).toBe("Show fewer");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(button);
    expect(screen.getAllByTestId("differing-link").length).toBe(3);
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it.each(["next", "past"] as const)("keeps the chosen %s week when the student comes back", async (chosen) => {
    const first = open(stubApi(), { kind: "course", courseId: INFO.id });
    fireEvent.click(await screen.findByTestId(`week-${chosen}-button`));
    first.unmount();
    open(stubApi(), { kind: "course", courseId: INFO.id });
    expect((await screen.findByTestId(`week-${chosen}-button`)).getAttribute("aria-pressed")).toBe("true");
  });

  it("scrolls the tab strip horizontally to reveal a clipped Past tab on selection and resize", async () => {
    open(stubApi(), { kind: "course", courseId: INFO.id });
    const pastTab = await screen.findByTestId("week-past-button");
    const strip = pastTab.parentElement as HTMLElement;
    const scrollTo = vi.fn(({ left }: ScrollToOptions) => {
      if (typeof left === "number") strip.scrollLeft = left;
    });
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 360 });
    Object.defineProperty(strip, "scrollTo", { configurable: true, value: scrollTo });
    Object.defineProperty(pastTab, "offsetLeft", { configurable: true, value: 240 });
    Object.defineProperty(pastTab, "offsetWidth", { configurable: true, value: 80 });

    fireEvent.click(pastTab);
    expect(scrollTo).toHaveBeenCalledWith({ left: 120, behavior: "auto" });

    strip.scrollLeft = 0;
    fireEvent(window, new Event("resize"));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 120, behavior: "auto" });
  });
});

describe("check page (rule 18)", () => {
  it("shows every date with its files and quotes, and picks none", async () => {
    open(stubApi(), { kind: "item", courseId: INFO.id, item: "assignment-4" });
    expect((await screen.findByTestId("check-heading")).textContent).toBe("Assignment 4");
    expect(screen.getByTestId("check-verdict-text").textContent).toBe("Your files give 2 different dates");
    expect(screen.getByText("The library doesn't pick one. Ask your instructor which date applies.")).toBeTruthy();
    const columns = screen.getAllByTestId("check-date-column");
    expect(columns.map((column) => within(column).getByRole("heading").textContent)).toEqual([
      "Wednesday, December 16",
      "Friday, December 18",
    ]);
    expect(within(columns[0]).getByText("2 files say this")).toBeTruthy();
    expect(within(columns[0]).getByText(A4_SYLLABUS)).toBeTruthy();
    expect(within(columns[1]).getByText("1 file says this")).toBeTruthy();
    const edEntry = within(columns[1]).getByTestId("check-file-entry");
    expect(edEntry.textContent).toContain("Assignment 4 extension");
    expect(edEntry.textContent).toContain("Ed, saved Dec 3");
    expect(within(edEntry).getByTestId("check-open-copy-link").getAttribute("href")).toBe(
      "#/courses/info-5940/documents/ed-a4?item=assignment-4",
    );
    const site = within(edEntry).getByTestId("check-open-site-link");
    expect(site.textContent).toBe("Open on Ed");
    expect(site.getAttribute("href")).toBe("https://edstem.org/us/courses/6/discussion/4417");
    expect(site.getAttribute("rel")).toContain("noreferrer");
    // Nothing says one date is the right one.
    expect(screen.queryByText(/^Due /)).toBeNull();
  });

  it("shows the date and how many files give it when they agree", async () => {
    open(stubApi(), { kind: "item", courseId: INFO.id, item: "final-project" });
    expect((await screen.findByTestId("check-verdict-text")).textContent).toBe("Due Friday, December 18");
    expect(screen.getByText("2 saved files give this date, and none gives another.")).toBeTruthy();
    expect(screen.getAllByTestId("check-date-column").length).toBe(1);
  });

  it("names an exam's place, and offers no site link for an imported file", async () => {
    open(stubApi(), { kind: "item", courseId: INFO.id, item: "final-exam" });
    expect((await screen.findByTestId("check-verdict-text")).textContent).toBe(
      "Thursday, December 17, Barton Hall 200",
    );
    expect(screen.getByText("One saved file gives this date. No other saved file mentions it.")).toBeTruthy();
    cleanup();
    open(stubApi(), { kind: "item", courseId: INFO.id, item: "quiz-5" });
    const entry = await screen.findByTestId("check-file-entry");
    expect(entry.textContent).toContain("Week 14 slides.pdf");
    expect(within(entry).queryByTestId("check-open-site-link")).toBeNull();
  });

  it("shows only Not in this course for an item the course does not have (rule 5)", async () => {
    open(stubApi(), { kind: "item", courseId: INFO.id, item: "final-essay" });
    expect((await screen.findByTestId("check-heading")).textContent).toBe("Not in this course");
    expect(screen.queryByTestId("check-dates-region")).toBeNull();
  });
});

describe("files page (rule 22)", () => {
  it("lists every file newest first", async () => {
    open(stubApi(), { kind: "files", courseId: INFO.id });
    const rows = await screen.findAllByTestId("files-row-link");
    expect(rows.map((row) => row.textContent)).toEqual([
      "AssignmentsCanvasSaved Dec 9",
      "Assignment 4 extensionEdSaved Dec 8",
      "Week 14 slides.pdfImportedSaved Dec 7",
      "SyllabusCanvasSaved Sep 1",
    ]);
  });

  it("searches names and read text, with a snippet for text matches", async () => {
    // Two passages of the same file match; the file shows once, with the
    // best-ranked passage.
    const searchText = vi.fn(() =>
      ok(
        textHits(
          ["doc-1", "Office hours are on Thursday in Gates."],
          ["doc-1", "No section on Thursday of week 15."],
        ),
      ),
    );
    open(stubApi({ searchText }), { kind: "files", courseId: INFO.id });
    fireEvent.change(await screen.findByTestId("files-search-input"), { target: { value: "Thursday" } });
    await waitFor(() => expect(searchText).toHaveBeenCalledWith(INFO.id, "thursday"));
    const rows = await screen.findAllByTestId("files-row-link");
    expect(rows.length).toBe(1);
    expect(within(rows[0]).getByTestId("files-snippet-text").textContent).toContain("Office hours");
  });

  it("says when text search is not available and searches names only (rule 11)", async () => {
    const searchText = vi.fn(() => ok<SearchResult>({ status: "index_unavailable", mode: "keyword", items: [] }));
    open(stubApi({ searchText }), { kind: "files", courseId: INFO.id });
    fireEvent.change(await screen.findByTestId("files-search-input"), { target: { value: "syllabus" } });
    expect((await screen.findByTestId("files-search-unavailable-text")).textContent).toContain(
      "Text search isn't available right now, so only file names were searched.",
    );
    // Not "Nothing matches": the name match still shows.
    expect(screen.queryByTestId("files-nothing-text")).toBeNull();
    expect(screen.getAllByTestId("files-row-link").map((row) => row.textContent)).toEqual([
      expect.stringContaining("Syllabus"),
    ]);
    fireEvent.click(screen.getByTestId("files-show-all-button"));
    expect(screen.getAllByTestId("files-row-link").length).toBe(4);
  });

  it("finds a file by a Chinese word in its name", async () => {
    const files = [
      doc({ id: "zh", documentTitle: "期中复习.pdf" }),
      doc({ id: "en", documentTitle: "Week 14 slides" }),
    ];
    open(stubApi({ listCourseDocuments: vi.fn(() => ok(files)) }), { kind: "files", courseId: INFO.id });
    fireEvent.change(await screen.findByTestId("files-search-input"), { target: { value: "期中" } });
    await waitFor(() =>
      expect(screen.getAllByTestId("files-row-link").map((row) => row.getAttribute("title"))).toEqual([
        "期中复习.pdf",
      ]),
    );
    expect(screen.queryByTestId("files-search-words-text")).toBeNull();
    // Only punctuation is not a word.
    fireEvent.change(screen.getByTestId("files-search-input"), { target: { value: "？！——" } });
    expect(screen.getByTestId("files-search-words-text").textContent).toBe(
      "Type a word with letters or numbers to search.",
    );
  });

  it("says when nothing matches, and clears the search", async () => {
    open(stubApi(), { kind: "files", courseId: INFO.id });
    fireEvent.change(await screen.findByTestId("files-search-input"), { target: { value: "zebra" } });
    expect((await screen.findByTestId("files-nothing-text")).textContent).toContain("Nothing matches “zebra”.");
    fireEvent.click(screen.getByTestId("files-clear-search-button"));
    expect(screen.getAllByTestId("files-row-link").length).toBe(4);
  });

  it("shows more files and fewer again with the same place (rule 20)", async () => {
    const many = Array.from({ length: 60 }, (_, index) =>
      doc({ id: `f${index}`, documentTitle: `Reading ${index + 1}`, firstSaved: "2026-10-01" }),
    );
    open(stubApi({ listCourseDocuments: vi.fn(() => ok(many)) }), { kind: "files", courseId: INFO.id });
    expect((await screen.findAllByTestId("files-row-link")).length).toBe(50);
    fireEvent.click(screen.getByTestId("files-show-more-button"));
    expect(screen.getAllByTestId("files-row-link").length).toBe(60);
    fireEvent.click(screen.getByTestId("files-show-fewer-button"));
    expect(screen.getAllByTestId("files-row-link").length).toBe(50);
  });
});

describe("saved file page (rules 5, 8, 9, 22)", () => {
  it("shows only Not in this course for another course's document (rule 5)", async () => {
    const api = stubApi({
      readDocument: vi.fn(() => notFound<StoredDocument>()),
      readHistory: vi.fn(() => notFound<StoredVersion[]>()),
    });
    openDocument(api, HIST.id);
    expect(await screen.findByTestId("document-heading")).toHaveProperty("textContent", "Not in this course");
    expect(screen.queryByText("Syllabus")).toBeNull();
    expect(screen.queryByTestId("document-dates-text")).toBeNull();
    expect(screen.queryByTestId("page-rail")).toBeNull();
    expect(screen.queryByTitle(/Original of/)).toBeNull();
    expect(api.readOriginal).not.toHaveBeenCalled();
  });

  it("shows a PDF original in a frame", async () => {
    openDocument(stubApi({ readOriginal: vi.fn(() => ok(bytes("%PDF-1.7\n1 0 obj"))) }));
    const frame = await screen.findByTestId("document-original-pdf");
    expect(frame.getAttribute("src")).toMatch(/^blob:/);
    expect(frame.getAttribute("title")).toBe("Original of Syllabus");
  });

  it("shows an HTML original in a sandbox with scripts off (rule 8)", async () => {
    const page = "<!doctype html><h1>Assignments</h1><script>parent.hacked = true</script>";
    openDocument(stubApi({ readOriginal: vi.fn(() => ok(bytes(page))) }));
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

  it("names where it came from, opens it on the site, and lists the dates found in it", async () => {
    openDocument(stubApi());
    expect((await screen.findByTestId("document-dates-text")).textContent).toBe("CanvasSaved Sep 1");
    const site = screen.getByTestId("document-open-site-link");
    expect(site.textContent).toBe("Open on Canvas");
    expect(site.getAttribute("href")).toBe("https://canvas.cornell.edu/courses/1/files/syllabus.pdf");
    const dates = await screen.findAllByTestId("document-date-link");
    expect(dates.map((link) => link.textContent)).toEqual([
      "Assignment 4Wed, Dec 16",
      "Final examThu, Dec 17",
      "Final projectFri, Dec 18",
    ]);
    expect(dates[0].getAttribute("href")).toBe("#/courses/info-5940/items/assignment-4");
  });

  it("opened from a check page, leads back to it and sets the quote in bold", async () => {
    const text = `INFO 5940 Syllabus\n\n${A4_SYLLABUS}\nFinal exam: December 17.`;
    openDocument(stubApi({ readOriginal: vi.fn(() => ok(bytes(text))) }), INFO.id, "doc-1", "assignment-4");
    expect((await screen.findByTestId("document-quote-text")).textContent).toBe(A4_SYLLABUS);
    const crumbs = screen.getAllByTestId("course-crumb-link");
    expect(crumbs.map((crumb) => crumb.textContent)).toEqual(["Courses", INFO.title, "Assignment 4"]);
    expect(crumbs[2].getAttribute("href")).toBe("#/courses/info-5940/items/assignment-4");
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

  it("shows a not-combined notice once without Split, with Merge and Dismiss actions", async () => {
    const message =
      "These files share many words, so they may be the same document. They were not combined.";
    const readMergeCandidates = vi.fn(() =>
      ok({
        candidates: [
          {
            documentId: "doc-2",
            title: "Assignments",
            origin: "https://canvas.cornell.edu/courses/1/assignments",
            overlap: 0.85,
            currentVersionId: "v2",
            revision: 1,
            documentTitle: "",
            folder: "",
            tags: [],
            authorityNote: "",
          },
        ],
      }),
    );
    const mergeDocument = vi.fn(() => ok({ merged: true as const, documentId: "doc-1" }));
    const dismissNotice = vi.fn(() => ok({ dismissed: true }));
    const readDocument = vi
      .fn()
      .mockImplementationOnce(() =>
        ok(
          doc({
            notices: [
              { kind: "same-document-flag", message },
              { kind: "same-document-flag", message: "Earlier warning wording." },
            ],
          }),
        ),
      )
      .mockImplementation(() => ok(doc({ notices: [] })));

    openDocument(
      stubApi({
        readDocument,
        readMergeCandidates,
        mergeDocument,
        dismissNotice,
      }),
    );
    const notices = await screen.findAllByTestId("document-notice-same-document-flag");
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(notice.textContent).toContain(message);
    expect(within(notice).queryByRole("button", { name: "Split" })).toBeNull();

    fireEvent.click(within(notice).getByTestId("document-merge-button"));
    const modal = await screen.findByTestId("merge-document-modal");
    expect(modal.contains(document.activeElement)).toBe(true);
    expect(modal.textContent).toContain("Assignments");
    expect(modal.textContent).toContain("85% word overlap");

    fireEvent.click(within(modal).getByTestId("merge-modal-confirm-button"));
    await waitFor(() =>
      expect(mergeDocument).toHaveBeenCalledWith(INFO.id, "doc-1", "doc-2", "v1", "v2", 1, 1, {}),
    );
    await waitFor(() => expect(screen.queryByTestId("document-notice-same-document-flag")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("document-heading")));
  });

  it("refreshes target and candidates on 409 conflict, preserves selection, and succeeds on retry", async () => {
    const message = "These files share many words, so they may be the same document. They were not combined.";
    const readDocument = vi
      .fn()
      .mockImplementationOnce(() =>
        ok(doc({ currentVersionId: "v1", revision: 1, notices: [{ kind: "same-document-flag", message }] })),
      )
      .mockImplementationOnce(() =>
        ok(doc({ currentVersionId: "v1-new", revision: 2, notices: [{ kind: "same-document-flag", message }] })),
      )
      .mockImplementation(() => ok(doc({ currentVersionId: "v1-new", revision: 3, notices: [] })));
    const readMergeCandidates = vi
      .fn()
      .mockImplementationOnce(() =>
        ok({
          candidates: [
            {
              documentId: "doc-2",
              title: "Other",
              origin: null,
              overlap: 0.9,
              currentVersionId: "v2",
              revision: 1,
              documentTitle: "",
              folder: "",
              tags: [],
              authorityNote: "",
            },
            {
              documentId: "doc-3",
              title: "Chosen",
              origin: null,
              overlap: 0.8,
              currentVersionId: "v3",
              revision: 1,
              documentTitle: "",
              folder: "",
              tags: [],
              authorityNote: "",
            },
          ],
        }),
      )
      .mockImplementation(() =>
        ok({
          candidates: [
            {
              documentId: "doc-2",
              title: "Other",
              origin: null,
              overlap: 0.9,
              currentVersionId: "v2",
              revision: 1,
              documentTitle: "",
              folder: "",
              tags: [],
              authorityNote: "",
            },
            {
              documentId: "doc-3",
              title: "Chosen",
              origin: null,
              overlap: 0.8,
              currentVersionId: "v3",
              revision: 1,
              documentTitle: "",
              folder: "",
              tags: [],
              authorityNote: "",
            },
          ],
        }),
      );
    const mergeDocument = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve({ kind: "conflict" as const, revision: 2 }))
      .mockImplementationOnce(() => ok({ merged: true as const, documentId: "doc-1" }));

    openDocument(stubApi({ readDocument, readMergeCandidates, mergeDocument }));
    const notice = await screen.findByTestId("document-notice-same-document-flag");
    fireEvent.click(within(notice).getByTestId("document-merge-button"));
    const modal = await screen.findByTestId("merge-document-modal");
    const radios = within(modal).getAllByRole("radio") as HTMLInputElement[];
    fireEvent.click(radios[1]);
    expect(radios[1].checked).toBe(true);

    fireEvent.click(within(modal).getByTestId("merge-modal-confirm-button"));
    await waitFor(() => expect(modal.textContent).toContain("One of the files changed"));
    await waitFor(() => expect((within(modal).getAllByRole("radio")[1] as HTMLInputElement).checked).toBe(true));

    fireEvent.click(within(modal).getByTestId("merge-modal-confirm-button"));
    await waitFor(() =>
      expect(mergeDocument).toHaveBeenLastCalledWith(INFO.id, "doc-1", "doc-3", "v1-new", "v3", 2, 1, {}),
    );
  });

  it("clears selection if the chosen candidate disappears on 409 and prompts for conflicting metadata", async () => {
    const message = "These files share many words, so they may be the same document. They were not combined.";
    const readDocument = vi
      .fn()
      .mockImplementation(() =>
        ok(
          doc({
            currentVersionId: "v1",
            revision: 1,
            documentTitle: "Target Title",
            notices: [{ kind: "same-document-flag", message }],
          }),
        ),
      );
    const readMergeCandidates = vi
      .fn()
      .mockImplementationOnce(() =>
        ok({
          candidates: [
            {
              documentId: "doc-2",
              title: "Source Title",
              origin: null,
              overlap: 0.9,
              currentVersionId: "v2",
              revision: 1,
              documentTitle: "Source Title",
              folder: "",
              tags: [],
              authorityNote: "",
            },
          ],
        }),
      )
      .mockImplementation(() =>
        ok({
          candidates: [
            {
              documentId: "doc-3",
              title: "Remaining File",
              origin: null,
              overlap: 0.8,
              currentVersionId: "v3",
              revision: 1,
              documentTitle: "",
              folder: "",
              tags: [],
              authorityNote: "",
            },
          ],
        }),
      );
    const mergeDocument = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve({ kind: "conflict" as const, revision: 1 }));

    openDocument(stubApi({ readDocument, readMergeCandidates, mergeDocument }));
    const notice = await screen.findByTestId("document-notice-same-document-flag");
    fireEvent.click(within(notice).getByTestId("document-merge-button"));
    const modal = await screen.findByTestId("merge-document-modal");
    const confirm = within(modal).getByTestId("merge-modal-confirm-button") as HTMLButtonElement;
    // Disabled until conflicting title is resolved.
    expect(confirm.disabled).toBe(true);
    fireEvent.click(within(modal).getByLabelText("Use “Source Title”"));
    expect(confirm.disabled).toBe(false);

    fireEvent.click(confirm);
    await waitFor(() => expect(modal.textContent).toContain("One of the files changed"));
    // Vanished doc-2 clears selection so doc-3 is not auto-selected.
    await waitFor(() => {
      const radios = within(modal).getAllByRole("radio") as HTMLInputElement[];
      expect(radios).toHaveLength(1);
      expect(radios[0].checked).toBe(false);
    });
    expect(confirm.disabled).toBe(true);
  });

  it("ignores stale reload responses after dismissing a notice", async () => {
    const message = "These files share many words, so they may be the same document. They were not combined.";
    let resolveStalePoll!: (value: ApiResult<StoredDocument>) => void;
    const stalePoll = new Promise<ApiResult<StoredDocument>>((resolve) => {
      resolveStalePoll = resolve;
    });
    const readDocument = vi
      .fn()
      .mockImplementationOnce(() =>
        ok(
          doc({
            notices: [{ kind: "same-document-flag", message }],
            jobs: [job({ status: "pending" })],
          }),
        ),
      )
      .mockImplementationOnce(() => stalePoll)
      .mockImplementation(() => ok(doc({ notices: [], jobs: [job({ status: "succeeded" })] })));
    const dismissNotice = vi.fn(() => ok({ dismissed: true }));

    open(stubApi({ readDocument, dismissNotice }), { kind: "document", courseId: INFO.id, documentId: "doc-1", item: null }, 10);
    const notice = await screen.findByTestId("document-notice-same-document-flag");
    await waitFor(() => expect(readDocument).toHaveBeenCalledTimes(2));

    fireEvent.click(within(notice).getByTestId("document-dismiss-notice-button"));
    await waitFor(() => expect(screen.queryByTestId("document-notice-same-document-flag")).toBeNull());

    resolveStalePoll(ok(doc({ notices: [{ kind: "same-document-flag", message }] })));
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(screen.queryByTestId("document-notice-same-document-flag")).toBeNull();
  });

  it("dismisses a not-combined notice from the banner", async () => {
    const message =
      "These files share many words, so they may be the same document. They were not combined.";
    const dismissNotice = vi.fn(() => ok({ dismissed: true }));
    const readDocument = vi
      .fn()
      .mockImplementationOnce(() => ok(doc({ notices: [{ kind: "same-document-flag", message }] })))
      .mockImplementation(() => ok(doc({ notices: [] })));

    openDocument(stubApi({ readDocument, dismissNotice }));
    const notice = await screen.findByTestId("document-notice-same-document-flag");
    fireEvent.click(within(notice).getByTestId("document-dismiss-notice-button"));
    await waitFor(() => expect(dismissNotice).toHaveBeenCalledWith(INFO.id, "doc-1"));
    await waitFor(() => expect(screen.queryByTestId("document-notice-same-document-flag")).toBeNull());
  });

  it("lists saved copies newest first, marks the one on screen, and opens an older one", async () => {
    const readOriginal = vi.fn((_course: string, _document: string, versionId: string) =>
      ok(bytes(`copy ${versionId}`)),
    );
    const api = stubApi({
      readDocument: vi.fn(() =>
        ok(doc({ firstSaved: "2026-09-01", lastConfirmed: "2026-10-03", currentVersionId: "v2" })),
      ),
      readHistory: vi.fn(() => ok([version("v1", "2026-08-20", false), version("v2", "2026-09-01", true)])),
      readOriginal,
    });
    openDocument(api);
    expect((await screen.findByTestId("document-original-text")).textContent).toBe("copy v2");
    expect(screen.getByTestId("document-dates-text").textContent).toBe(
      "CanvasSaved Sep 1Saved again Oct 3",
    );
    const rows = screen.getAllByTestId("document-version-button");
    expect(rows.map((row) => row.textContent)).toEqual(["Sep 1Current", "Aug 20Older copy"]);
    expect(rows[0].getAttribute("aria-current")).toBe("true");
    fireEvent.click(rows[1]);
    await waitFor(() => expect(screen.getByTestId("document-original-text").textContent).toBe("copy v1"));
    expect(screen.getByRole("heading", { name: "Saved copy from Aug 20" })).toBeTruthy();
    expect(screen.getByTestId("document-dates-text").textContent).toBe("CanvasSaved Aug 20Older copy");
    expect(screen.getAllByTestId("document-version-button")[1].getAttribute("aria-current")).toBe("true");
    expect(readOriginal).toHaveBeenLastCalledWith(INFO.id, "doc-1", "v1");
  });

  function docxBytes(): Uint8Array {
    const name = new TextEncoder().encode("word/document.xml");
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    return local;
  }

  it("shows each saved copy's own reading text", async () => {
    const readDocumentPassages = vi.fn(
      async (_course: string, _document: string, _offset: number, versionId?: string) =>
        ok({
          items: [{ quote: versionId === "v1" ? "Older handout." : "Current handout." }],
          totalPassages: 1,
          nextOffset: null,
          textReadId: versionId ?? "current",
          reason: null,
        }),
    );
    openDocument(stubApi({
      readDocument: vi.fn(() =>
        ok(doc({ firstSaved: "2026-09-01", lastConfirmed: "2026-10-03", currentVersionId: "v2" })),
      ),
      readHistory: vi.fn(() => ok([version("v1", "2026-08-20", false), version("v2", "2026-09-01", true)])),
      readOriginal: vi.fn(() => ok(docxBytes())),
      readDocumentPassages,
    }));
    expect((await screen.findByTestId("document-original-office-text")).textContent).toBe("Current handout.");
    fireEvent.click(screen.getAllByTestId("document-version-button")[1]);
    await waitFor(() =>
      expect(screen.getByTestId("document-original-office-text").textContent).toBe("Older handout."),
    );
    expect(readDocumentPassages).toHaveBeenLastCalledWith(INFO.id, "doc-1", 0, "v1", undefined);
  });

  it("shows the reading text after extraction finishes", async () => {
    let ready = false;
    const readDocument = vi.fn(async () =>
      ok(doc({ jobs: [job({ status: ready ? "succeeded" : "pending", attempts: ready ? 1 : 0 })] })),
    );
    const readDocumentPassages = vi.fn(async () =>
      ready
        ? ok({ items: [{ quote: "Ready text." }], totalPassages: 1, nextOffset: null, textReadId: "read-1", reason: null })
        : ok({ items: [], totalPassages: 0, nextOffset: null, textReadId: null, reason: null }),
    );
    open(
      stubApi({
        readDocument,
        readDocumentPassages,
        readOriginal: vi.fn(() => ok(docxBytes())),
      }),
      { kind: "document", courseId: INFO.id, documentId: "doc-1", item: null },
      20,
    );
    expect(await screen.findByText("Loading the reading copy…")).toBeTruthy();
    ready = true;
    expect((await screen.findByTestId("document-original-office-text")).textContent).toBe("Ready text.");
  });

  it("says when the reading copy stops early", async () => {
    const readDocumentPassages = vi.fn(async (_course: string, _document: string, offset: number) =>
      ok({
        items: [{ quote: `P${offset}.` }],
        totalPassages: 100,
        nextOffset: offset + 1,
        textReadId: "read-1",
        reason: offset === 0 ? "Reading stopped because the sheet is too large to lay out." : null,
      }),
    );
    openDocument(stubApi({
      readOriginal: vi.fn(() => ok(docxBytes())),
      readDocumentPassages,
    }));
    const text = await screen.findByTestId("document-original-office-text");
    expect(text.textContent).toContain("P0.");
    expect(text.textContent).toContain("P39.");
    expect(text.textContent).not.toContain("P40.");
    const note = screen.getByTestId("document-original-office-limit").textContent ?? "";
    expect(note).toContain("too large to lay out");
    expect(note).toContain("stops after the first part");
    expect(readDocumentPassages).toHaveBeenCalledTimes(40);
  });

  it("shows why an Office reading stopped before producing text", async () => {
    const reason = "Reading stopped because the sheet is too large to lay out.";
    openDocument(stubApi({
      readOriginal: vi.fn(() => ok(docxBytes())),
      readDocumentPassages: vi.fn(() => ok({
        items: [], totalPassages: 0, nextOffset: null, textReadId: "read-1", reason,
      })),
    }));
    expect(await screen.findByText(`This is a Word document. ${reason} Download it to open it.`)).toBeTruthy();
  });

  it("keeps the pages already read when a later page fails", async () => {
    let page = 0;
    openDocument(stubApi({
      readOriginal: vi.fn(() => ok(docxBytes())),
      readDocumentPassages: vi.fn(async () => {
        page += 1;
        return page === 1
          ? ok({ items: [{ quote: "First page." }], totalPassages: 2, nextOffset: 1, textReadId: "read-1", reason: null })
          : Promise.resolve({ kind: "error", message: "The library stopped answering." } as ApiResult<never>);
      }),
    }));
    // The first page did arrive, so it stays on screen with the reason the
    // rest could not be fetched, instead of a claim that nothing was read.
    const text = await screen.findByTestId("document-original-office-text");
    expect(text.textContent).toContain("First page.");
    expect(screen.getByTestId("document-original-office-limit").textContent)
      .toContain("The library stopped answering.");
  });

  it("shows why a failed Office read left no text at all", async () => {
    const reason = "The file could not be opened.";
    openDocument(stubApi({
      readOriginal: vi.fn(() => ok(docxBytes())),
      readDocumentPassages: vi.fn(() => ok({
        items: [], totalPassages: 0, nextOffset: null, textReadId: null, reason,
      })),
    }));
    expect(await screen.findByText(`This is a Word document. ${reason} Download it to open it.`)).toBeTruthy();
  });

  it("shows an older copy once that copy's reading finishes", async () => {
    let olderReady = false;
    const readHistory = vi.fn(async () => ok([
      version("v1", "2026-08-20", false, olderReady ? "succeeded" : "pending"),
      version("v2", "2026-09-01", true, "succeeded"),
    ]));
    const readDocumentPassages = vi.fn(
      async (_course: string, _document: string, _offset: number, versionId?: string) =>
        ok(versionId === "v1" && olderReady
          ? { items: [{ quote: "Older handout." }], totalPassages: 1, nextOffset: null, textReadId: "old", reason: null }
          : versionId === "v1"
            ? { items: [], totalPassages: 0, nextOffset: null, textReadId: null, reason: null }
            : { items: [{ quote: "Current handout." }], totalPassages: 1, nextOffset: null, textReadId: "new", reason: null }),
    );
    open(
      stubApi({
        readDocument: vi.fn(() => ok(doc({
          currentVersionId: "v2",
          jobs: [job({ status: "succeeded" })],
        }))),
        readHistory,
        readOriginal: vi.fn(() => ok(docxBytes())),
        readDocumentPassages,
      }),
      { kind: "document", courseId: INFO.id, documentId: "doc-1", item: null },
      20,
    );
    expect((await screen.findByTestId("document-original-office-text")).textContent).toBe("Current handout.");
    fireEvent.click(screen.getAllByTestId("document-version-button")[1]);
    expect(await screen.findByText("Loading the reading copy…")).toBeTruthy();
    olderReady = true;
    expect((await screen.findByTestId("document-original-office-text")).textContent).toBe("Older handout.");
  });

  it("shows all saved copies and fewer again with the same button (rule 20)", async () => {
    const history = Array.from({ length: 7 }, (_, index) =>
      version(`v${index + 1}`, `2026-09-0${index + 1}`, index === 6),
    );
    openDocument(stubApi({ readHistory: vi.fn(() => ok(history)) }));
    expect((await screen.findAllByTestId("document-version-button")).length).toBe(5);
    const button = screen.getByTestId("document-all-versions-button");
    expect(button.textContent).toBe("Show all 7");
    fireEvent.click(button);
    expect(screen.getAllByTestId("document-version-button").length).toBe(7);
    expect(button.textContent).toBe("Show fewer");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(button);
    expect(screen.getAllByTestId("document-version-button").length).toBe(5);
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
    expect(screen.getByTestId("document-dates-text").textContent).toBe("ImportedSaved Sep 1");
    expect(screen.queryByTestId("document-open-site-link")).toBeNull();
    expect(screen.getByTestId("document-job-text-read-status-text").textContent).toBe("Couldn't read");
    expect(screen.getByTestId("document-job-text-read-reason-text").textContent).toBe("The PDF has no pages.");
  });

  it("lists every place a merged file came from", async () => {
    openDocument(
      stubApi({
        readDocument: vi.fn(() =>
          ok(
            doc({
              places: [
                { kind: "web", label: "https://canvas.cornell.edu/courses/1/files/syllabus.pdf" },
                { kind: "local", label: "syllabus-v2.pdf" },
              ],
            }),
          ),
        ),
      }),
    );
    const places = await screen.findAllByTestId("document-place-text");
    expect(places.map((place) => place.textContent)).toEqual(["syllabus.pdf", "syllabus-v2.pdf"]);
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

  it("still opens the file when its dates cannot be read", async () => {
    openDocument(
      stubApi({
        readConflicts: vi.fn(() =>
          Promise.resolve<ApiResult<CourseConflicts>>({ kind: "error", message: "No answer." }),
        ),
      }),
    );
    expect((await screen.findByTestId("document-heading")).textContent).toBe("Syllabus");
    expect(screen.queryByTestId("document-date-link")).toBeNull();
  });
});

describe("saved file details (Step 8, rule 4)", () => {
  it("a stale edit gets 409: nothing is overwritten and the form shows the newer details", async () => {
    const newer = doc({ revision: 2, documentTitle: "Syllabus (spring)", tags: ["exam"] });
    const readDocument = vi.fn().mockReturnValueOnce(ok(doc())).mockReturnValue(ok(newer));
    const editMetadata = vi.fn(() => Promise.resolve<ApiResult<never>>({ kind: "conflict", revision: 2 }));
    openDocument(stubApi({ readDocument, editMetadata }));
    fireEvent.click(await screen.findByTestId("details-edit-button"));
    fireEvent.change(screen.getByTestId("details-title-input"), { target: { value: "My syllabus" } });
    fireEvent.click(screen.getByTestId("details-save-button"));

    const changed = await screen.findByTestId("details-changed-text");
    expect(changed.textContent).toBe(
      "These details changed since you opened them, so your changes weren't saved. The form now shows the newer details.",
    );
    await waitFor(() => expect(document.activeElement).toBe(changed));
    expect(editMetadata).toHaveBeenCalledWith("doc-1", {
      title: "My syllabus",
      folder: "",
      tags: [],
      authorityNote: "",
      course: INFO,
      expectedRevision: 1,
    });
    expect((screen.getByTestId("details-title-input") as HTMLInputElement).value).toBe("Syllabus (spring)");
    expect((screen.getByTestId("details-tags-input") as HTMLInputElement).value).toBe("exam");
    expect(screen.getByTestId("document-heading").textContent).toBe("Syllabus (spring)");
  });

  it("saves in the same course, closes the form, and shows the saved details", async () => {
    const after = doc({ revision: 2, folder: "Week 1", authorityNote: "From the instructor" });
    const readDocument = vi.fn().mockReturnValueOnce(ok(doc())).mockReturnValue(ok(after));
    const editMetadata = vi.fn(() =>
      ok({
        documentId: "doc-1",
        revision: 2,
        courseId: INFO.id,
        title: "Syllabus",
        folder: "Week 1",
        tags: [],
        authorityNote: "From the instructor",
      }),
    );
    openDocument(stubApi({ readDocument, editMetadata }));
    fireEvent.click(await screen.findByTestId("details-edit-button"));
    fireEvent.change(screen.getByTestId("details-folder-input"), { target: { value: "Week 1" } });
    fireEvent.change(screen.getByTestId("details-note-input"), { target: { value: "From the instructor" } });
    fireEvent.click(screen.getByTestId("details-save-button"));
    expect((await screen.findByTestId("details-saved-text")).textContent).toBe("Details saved.");
    expect(screen.queryByTestId("details-form")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("details-folder-text").textContent).toBe("Week 1"));
    expect(screen.getByTestId("details-note-text").textContent).toBe("From the instructor");
  });

  it("opens the file's new place after it moves", async () => {
    const editMetadata = vi.fn(() =>
      ok({ documentId: "doc-1", revision: 2, courseId: HIST.id, title: "", folder: "", tags: [], authorityNote: "" }),
    );
    openDocument(stubApi({ editMetadata }));
    fireEvent.click(await screen.findByTestId("details-edit-button"));
    fireEvent.change(screen.getByTestId("details-course-select"), { target: { value: HIST.id } });
    fireEvent.click(screen.getByTestId("details-save-button"));
    await waitFor(() => expect(window.location.hash).toBe("#/courses/hist-2000/documents/doc-1"));
    window.location.hash = "";
  });
});

describe("loading", () => {
  it("shows nothing for a fast read and Loading… only for a slow one (rule 21)", async () => {
    const never = () => new Promise<ApiResult<Course[]>>(() => {});
    open(stubApi({ listCourses: vi.fn(never) }), { kind: "home" });
    expect(screen.getByTestId("page-loading").textContent).toBe("");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(screen.getByTestId("page-loading").textContent).toBe("");
    expect(await screen.findByText("Loading…", {}, { timeout: 1000 })).toBeTruthy();
  });
});
