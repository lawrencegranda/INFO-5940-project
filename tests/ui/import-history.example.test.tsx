// @vitest-environment happy-dom
// Step 12a: "Imported before" on the Import page lists files imported from
// this computer, newest first, with the course or inbox each went to.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryApi } from "../../src/ui/screens/ImportHistory.tsx";
import { ImportHistory } from "../../src/ui/screens/ImportHistory.tsx";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T12:00:00") });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const course = { id: "info-5940", title: "INFO 5940 Applied Generative AI" };
const doc = (id: string, place: { kind: string; label: string }, firstSaved: string) => ({
  id, courseId: null, title: "", documentTitle: "", folder: "", tags: [], authorityNote: "", revision: 1,
  currentVersionId: "v", firstSaved, lastConfirmed: firstSaved, notices: [], places: [place], jobs: [],
});

function api(overrides: Partial<HistoryApi> = {}): HistoryApi {
  return {
    listInbox: async () => ({ kind: "ok", value: [
      doc("a", { kind: "local", label: "Week 14 notes.txt" }, "2026-12-10"),
      doc("w", { kind: "web", label: "https://x.example/page" }, "2026-12-12"),
    ] }),
    listCourses: async () => ({ kind: "ok", value: [course] }),
    listCourseDocuments: async () => ({ kind: "ok", value: [doc("b", { kind: "local", label: "Lecture 12.pdf" }, "2026-12-11")] }),
    ...overrides,
  } as HistoryApi;
}

describe("imported before", () => {
  it("lists imports newest first with where each went, and links to it", async () => {
    render(<ImportHistory api={api()} refresh="0" />);
    const rows = await screen.findAllByTestId("import-history-row");
    expect(rows.map((row) => row.textContent)).toEqual(["Lecture 12.pdfINFO 5940 · Dec 11", "Week 14 notes.txtInbox · Dec 10"]);
    expect(within(rows[0]).getByRole("link").getAttribute("href")).toBe("#/courses/info-5940/documents/b");
    expect(within(rows[1]).getByRole("link").getAttribute("href")).toBe("#/inbox");
    expect(screen.getByRole("heading", { name: /Imported before/ }).textContent).toBe("Imported before 2");
  });

  it("says what the list is for when nothing was imported yet", async () => {
    render(<ImportHistory api={api({ listInbox: async () => ({ kind: "ok", value: [] }) as never, listCourseDocuments: async () => ({ kind: "ok", value: [] }) as never })} refresh="0" />);
    expect((await screen.findByTestId("import-history-empty-text")).textContent).toContain("with the course or inbox each one went to");
  });

  it("says the library isn't answering instead of showing an empty list", async () => {
    render(<ImportHistory api={api({ listInbox: async () => ({ kind: "error", message: "not answering" }) as never })} refresh="0" />);
    expect((await screen.findByTestId("import-history-off-text")).textContent).toContain("isn't answering");
    expect(screen.queryByTestId("import-history-row")).toBeNull();
  });
});
