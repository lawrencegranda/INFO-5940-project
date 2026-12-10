import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { WORD_INDEX_TABLE } from "../../src/library/index/word-index.ts";
import { createJobRunner, type ExtractionDraft, type TextExtractor } from "../../src/library/jobs.ts";
import { searchCourse } from "../../src/library/query/word-search.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";

// Step 8 of the model and search plan: the word index stays in step with
// saves, background reads, retries and merges, with no manual refresh.

const info: Course = { id: "info-5940", title: "INFO 5940" };
const syllabus = { kind: "web" as const, address: "https://canvas.example.edu/syllabus" };

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function libraryDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "course-copilot-"));
  dirs.push(dir);
  return dir;
}

function success(text: string): ExtractionDraft {
  return { status: "success", text, reason: null, passages: [{ text, location: { kind: "page", page: 1 } }] };
}

const failure: ExtractionDraft = { status: "failed", text: "", reason: "Synthetic failure." };

// Answers each read with the next draft; repeats the last one.
function scripted(...drafts: ExtractionDraft[]): TextExtractor {
  let next = 0;
  return {
    async read() {
      const draft = drafts[Math.min(next, drafts.length - 1)];
      next += 1;
      if (!draft) throw new Error("No scripted draft.");
      return draft;
    },
  };
}

function save(store: LibraryStore, bytes: string, place = syllabus) {
  const saved = store.save({ place, bytes: Buffer.from(bytes), course: info, failureReason: null, day: "2026-12-08" });
  if (!saved.stored || !saved.jobId) throw new Error("Expected a stored original with a job.");
  return { ...saved, jobId: saved.jobId };
}

const ids = (store: LibraryStore, query: string) =>
  searchCourse(store, { courseId: info.id, query }).items.map((item) => item.ref.documentId);

describe("word index wiring", () => {
  it("indexes a background read as soon as it succeeds", async () => {
    const store = openStore(libraryDir());
    try {
      const saved = save(store, "syllabus");
      expect(ids(store, "monday")).toEqual([]);
      await createJobRunner(store, scripted(success("Project due Monday."))).schedule(saved.jobId);
      expect(store.getJob(saved.jobId)?.status).toBe("succeeded");
      expect(ids(store, "monday")).toEqual([saved.documentId]);
    } finally {
      store.close();
    }
  });

  it("drops the old entry when a new version is saved, and indexes it after a manual retry", async () => {
    const store = openStore(libraryDir());
    try {
      const first = save(store, "syllabus v1");
      await createJobRunner(store, scripted(success("Exam on Friday."))).schedule(first.jobId);
      expect(ids(store, "friday")).toEqual([first.documentId]);

      const revised = save(store, "syllabus v2");
      expect(revised.documentId).toBe(first.documentId);
      // The save response is ready before any read of the new version.
      expect(ids(store, "friday")).toEqual([]);

      await createJobRunner(store, scripted(failure)).schedule(revised.jobId);
      expect(store.getJob(revised.jobId)?.status).toBe("failed");
      expect(store.getJob(revised.jobId)?.attempts).toBe(2);
      expect(ids(store, "friday")).toEqual([]);

      await createJobRunner(store, scripted(success("Exam moved to Monday."))).retry(revised.jobId);
      expect(store.getJob(revised.jobId)?.status).toBe("succeeded");
      expect(ids(store, "monday")).toEqual([first.documentId]);
      expect(ids(store, "friday")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("moves the entry to the target document after a merge", async () => {
    const store = openStore(libraryDir());
    try {
      const target = save(store, "target");
      await createJobRunner(store, scripted(success("Lab one due Friday."))).schedule(target.jobId);
      const source = save(store, "source", { kind: "web", address: "https://canvas.example.edu/copy" });
      await createJobRunner(store, scripted(success("Lab one due Sunday."))).schedule(source.jobId);
      expect(ids(store, "sunday")).toEqual([source.documentId]);

      store.mergeInto(target.documentId, source.documentId, "Same document.");
      expect(ids(store, "sunday")).toEqual([target.documentId]);
      expect(ids(store, "friday")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("fills the index once for a library saved before the index existed", async () => {
    const dir = libraryDir();
    const before = openStore(dir);
    const saved = save(before, "syllabus");
    await createJobRunner(before, scripted(success("Office hours Wednesday."))).schedule(saved.jobId);
    before.close();

    const raw = new DatabaseSync(join(dir, "library.sqlite"));
    raw.exec(`DROP TABLE ${WORD_INDEX_TABLE}`);
    raw.close();

    const reopened = openStore(dir);
    try {
      expect(ids(reopened, "wednesday")).toEqual([saved.documentId]);
    } finally {
      reopened.close();
    }
  });

  it("leaves the existing whole-document search response unchanged", async () => {
    const store = openStore(libraryDir());
    try {
      const saved = save(store, "syllabus");
      await createJobRunner(store, scripted(success("Quiz on Tuesday."))).schedule(saved.jobId);
      expect(createCourseGate(store).search(info.id, "tues")).toEqual([
        { documentId: saved.documentId, text: "Quiz on Tuesday." },
      ]);
    } finally {
      store.close();
    }
  });
});
