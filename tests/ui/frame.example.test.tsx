// @vitest-environment happy-dom
// Step 7: the shared frame (screen rules 14, 15, 16, 20). The navigation
// panel, the theme switch, and Import and Inbox inside the frame.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, Course, LibraryApi, StoredDocument } from "../../src/ui/api.ts";
import { App, screenFromHash } from "../../src/ui/App.tsx";
import { createImportMemory, memoryStore } from "../../src/ui/import-memory.ts";
import { createImportQueue } from "../../src/ui/import-queue.ts";
import { forgetCourseViews } from "../../src/ui/screens/Course.tsx";
import { COURSE_COLOURS_KEY } from "../../src/ui/course-colours.ts";
import { readTheme, THEME_KEY } from "../../src/ui/theme.ts";

const INFO: Course = { id: "info-5940", title: "INFO 5940 Applied Generative AI" };
const HIST: Course = { id: "hist-2000", title: "HIST 2000 Modern Europe" };

const ok = <T,>(value: T): Promise<ApiResult<T>> => Promise.resolve({ kind: "ok", value });

function stubApi(courses: Course[] = [INFO, HIST]): LibraryApi {
  return {
    listCourses: vi.fn(() => ok(courses)),
    listInbox: vi.fn(() => ok<StoredDocument[]>([])),
    listCourseDocuments: vi.fn(() => ok<StoredDocument[]>([])),
    readConflicts: vi.fn((courseId: string) => ok({ courseId, results: [], notBuilt: [], factsBuilding: [] })),
  } as unknown as LibraryApi;
}

function renderApp(hash = "", courses?: Course[]) {
  window.location.hash = hash;
  const api = stubApi(courses);
  const queue = createImportQueue(api, createImportMemory(memoryStore()));
  render(<App api={api} queue={queue} pickFiles={null} pollMs={0} today="2026-12-10" />);
  return api;
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  cleanup();
  forgetCourseViews();
  window.location.hash = "";
});

describe("frame (rule 14)", () => {
  it("opens the inbox by default, inside the frame, with the four screens", async () => {
    renderApp();
    const nav = screen.getByRole("navigation", { name: "Library" });
    for (const id of ["import", "inbox", "courses", "ask"]) {
      expect(within(nav).getByTestId(`nav-${id}-link`).getAttribute("href")).toBe(`#/${id}`);
    }
    expect(screen.getByTestId("nav-inbox-link").getAttribute("aria-current")).toBe("page");
    const region = screen.getByTestId("inbox-screen-region");
    expect(within(region).getByRole("heading", { level: 1 }).textContent).toBe("Inbox");
    await waitFor(() => expect(screen.getAllByTestId("nav-course-link")).toHaveLength(2));
  });

  it("shows Import in the frame, unchanged", async () => {
    renderApp("#/import");
    const region = screen.getByTestId("import-screen-region");
    expect(within(region).getByRole("heading", { level: 1 }).textContent).toBe("Import");
    expect(within(region).getByTestId("import-drop-region")).toBeTruthy();
    expect(screen.getByTestId("nav-import-link").getAttribute("aria-current")).toBe("page");
  });

  it("lists the courses with their colours, and marks the course being read (rule 16)", async () => {
    renderApp("#/courses/hist-2000");
    const links = await screen.findAllByTestId("nav-course-link");
    expect(links.map((link) => link.textContent)).toEqual(["INFO 5940", "HIST 2000"]);
    expect(links[0].getAttribute("style")).toContain("--course-1");
    expect(links[1].getAttribute("style")).toContain("--course-2");
    expect(links[1].getAttribute("aria-current")).toBe("page");
    expect(links[0].getAttribute("aria-current")).toBeNull();
    // Inside a course, Courses is the section, not the page.
    expect(screen.getByTestId("nav-courses-link").getAttribute("aria-current")).toBe("true");
  });

  it("keeps each course's colour when a course is added (rule 16)", async () => {
    renderApp("#/inbox");
    await waitFor(() => expect(screen.getAllByTestId("nav-course-link")).toHaveLength(2));
    expect(JSON.parse(localStorage.getItem(COURSE_COLOURS_KEY) ?? "{}")).toEqual({
      "info-5940": 0,
      "hist-2000": 1,
    });

    // ECON sorts first, but the two older courses keep their colours and
    // ECON takes the next free one.
    cleanup();
    const ECON: Course = { id: "econ-1110", title: "ECON 1110 Microeconomics" };
    renderApp("#/inbox", [ECON, INFO, HIST]);
    await waitFor(() => expect(screen.getAllByTestId("nav-course-link")).toHaveLength(3));
    const style = (name: string) =>
      screen
        .getAllByTestId("nav-course-link")
        .find((link) => link.textContent === name)
        ?.getAttribute("style");
    expect(style("ECON 1110")).toContain("--course-3");
    expect(style("INFO 5940")).toContain("--course-1");
    expect(style("HIST 2000")).toContain("--course-2");
  });

  it("reads the screen from the hash", () => {
    expect(screenFromHash("#/courses/info-5940/items/assignment-4")).toBe("courses");
    expect(screenFromHash("#/courses?x")).toBe("courses");
    expect(screenFromHash("#/nowhere")).toBe("inbox");
  });
});

describe("theme switch (rule 15)", () => {
  it("keeps the choice and applies it, and Auto follows the system again", () => {
    renderApp();
    expect(screen.getByTestId("theme-auto-button").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("theme-dark-button"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(screen.getByTestId("theme-dark-button").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("nav-theme-toggle").textContent).toBe("Theme: Dark");

    cleanup();
    renderApp();
    expect(readTheme()).toBe("dark");
    expect(screen.getByTestId("theme-dark-button").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("theme-auto-button"));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it("applies a saved theme before the page draws, from the page's own script", () => {
    const html = readFileSync(join(process.cwd(), "src", "ui", "index.html"), "utf8");
    const inline = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
    expect(html.indexOf(inline)).toBeLessThan(html.indexOf("/ui/styles.css"));
    localStorage.setItem(THEME_KEY, "light");
    new Function(inline)();
    expect(document.documentElement.dataset.theme).toBe("light");
    delete document.documentElement.dataset.theme;
    localStorage.setItem(THEME_KEY, "purple");
    new Function(inline)();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("opens and closes the phone theme menu with the same button (rule 20)", () => {
    renderApp();
    const toggle = screen.getByTestId("nav-theme-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("navigation", { name: "Library" }).className).toContain("theme-open");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});
