// GET /courses/:courseId/documents and the place labels on the shared
// document read (issue 14, approved by Lawrence on 2026-12-09).
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course, SourcePlace } from "../../src/library/domain.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

const INFO: Course = { id: "info-5940", title: "INFO 5940" };
const HIST: Course = { id: "hist-2000", title: "HIST 2000" };

function save(
  store: LibraryStore,
  place: SourcePlace,
  body: string,
  course: Course | null,
): string {
  const saved = store.save({
    place,
    bytes: Buffer.from(body),
    course,
    failureReason: null,
    day: "2026-12-05",
  });
  if (!saved.stored) throw new Error(saved.reason);
  return saved.documentId;
}

describe("course documents read", () => {
  it("lists only that course's files, and nothing for an unknown course", () => {
    const { store, cleanup } = tempStore();
    try {
      const gate = createCourseGate(store);
      const first = save(store, { kind: "web", address: "https://canvas.example.edu/files/1" }, "one", INFO);
      const second = save(store, { kind: "web", address: "https://canvas.example.edu/files/2" }, "two", INFO);
      save(store, { kind: "web", address: "https://canvas.example.edu/files/3" }, "three", HIST);
      save(store, { kind: "web", address: "https://canvas.example.edu/files/4" }, "four", null);

      const listed = gate.listCourseDocuments(INFO.id);
      expect(listed.found).toBe(true);
      if (!listed.found) return;
      expect(listed.value.map((document) => document.id).sort()).toEqual([first, second].sort());
      expect(listed.value.every((document) => document.courseId === INFO.id)).toBe(true);

      expect(gate.listCourseDocuments("no-such-course")).toEqual({ found: false });
    } finally {
      cleanup();
    }
  });

  it("lists a course whose files all moved out as empty", () => {
    const { store, cleanup } = tempStore();
    try {
      const gate = createCourseGate(store);
      const id = save(store, { kind: "web", address: "https://canvas.example.edu/files/5" }, "five", INFO);
      const moved = store.updateMetadata(id, {
        title: "",
        folder: "",
        tags: [],
        authorityNote: "",
        course: null,
        expectedRevision: 1,
      });
      expect(moved.kind).toBe("ok");
      expect(gate.listCourseDocuments(INFO.id)).toEqual({ found: true, value: [] });
    } finally {
      cleanup();
    }
  });

  it("names each place: the address for web, the file name for local, never the import id", () => {
    const { store, cleanup } = tempStore();
    try {
      const web = save(store, { kind: "web", address: "https://canvas.example.edu/files/6/syllabus.pdf" }, "web", INFO);
      const local = save(
        store,
        { kind: "local", importIdentity: "import-7f3a", displayName: "Week 3 notes.pdf" },
        "local",
        INFO,
      );
      expect(store.getDocument(web)?.places).toEqual([
        { kind: "web", label: "https://canvas.example.edu/files/6/syllabus.pdf" },
      ]);
      const places = store.getDocument(local)?.places ?? [];
      expect(places).toEqual([{ kind: "local", label: "Week 3 notes.pdf" }]);
      expect(JSON.stringify(places)).not.toContain("import-7f3a");
      // The inbox read carries the same field.
      const inbox = save(store, { kind: "web", address: "https://canvas.example.edu/files/8" }, "inbox", null);
      expect(store.listInbox().find((document) => document.id === inbox)?.places).toEqual([
        { kind: "web", label: "https://canvas.example.edu/files/8" },
      ]);
    } finally {
      cleanup();
    }
  });

  it("answers over HTTP: 200 with the list, 404 for an unknown course", async () => {
    const { store, cleanup } = tempStore();
    const extractor: TextExtractor = {
      async read() {
        return { status: "success", text: "done", reason: null };
      },
    };
    const server = await startLibraryServer(
      { store, gate: createCourseGate(store), jobs: createJobRunner(store, extractor) },
      0,
    );
    try {
      const id = save(store, { kind: "web", address: "https://canvas.example.edu/files/9" }, "nine", INFO);
      const base = `http://127.0.0.1:${server.port}`;
      const listed = await fetch(`${base}/courses/${INFO.id}/documents`);
      expect(listed.status).toBe(200);
      const body = (await listed.json()) as { found: boolean; value: Array<{ id: string }> };
      expect(body.found).toBe(true);
      expect(body.value.map((document) => document.id)).toEqual([id]);

      const missing = await fetch(`${base}/courses/no-such-course/documents`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ found: false });
    } finally {
      await server.close();
      cleanup();
    }
  });
});
