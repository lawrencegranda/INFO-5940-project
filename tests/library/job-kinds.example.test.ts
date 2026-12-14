// Job kinds on documents (library screens plan Step 5; issue 14, Question 3).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

const course = { id: "info-5940", title: "INFO 5940" };

function save(store: LibraryStore, text: string, address: string, inCourse = false) {
  const saved = store.save({
    place: { kind: "web", address },
    bytes: Buffer.from(text),
    course: inCourse ? course : null,
    failureReason: null,
    day: "2026-12-09",
  });
  if (!saved.stored) throw new Error(saved.reason);
  return saved;
}

describe("job kinds", () => {
  it("lists one text-read job on a new save, in the inbox and on the job", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, "Week 1 notes", "https://canvas.example.edu/files/1");
      const [inbox] = store.listInbox();
      expect(inbox.jobs).toEqual([
        { id: saved.jobId, kind: "text-read", status: "pending", message: null, attempts: 0 },
      ]);
      expect(store.getJob(saved.jobId ?? "")?.kind).toBe("text-read");
    } finally {
      cleanup();
    }
  });

  it("shows a retried job's new status on the course document read", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, "Syllabus", "https://canvas.example.edu/files/2", true);
      let failing = true;
      const extractor: TextExtractor = {
        async read() {
          return failing
            ? { status: "failed", text: "", reason: "The reader stopped on page 3." }
            : { status: "success", text: "Syllabus", reason: null };
        },
      };
      const runner = createJobRunner(store, extractor);
      await runner.schedule(saved.jobId ?? "");
      const gate = createCourseGate(store);
      const failed = gate.readDocument(course.id, saved.documentId);
      expect(failed.found && failed.value.jobs).toEqual([
        {
          id: saved.jobId,
          kind: "text-read",
          status: "failed",
          message: "The reader stopped on page 3.",
          attempts: 2,
        },
      ]);

      failing = false;
      await runner.retry(saved.jobId ?? "");
      const retried = gate.readDocument(course.id, saved.documentId);
      expect(retried.found && retried.value.jobs.map((job) => job.status)).toEqual([
        "succeeded",
      ]);
    } finally {
      cleanup();
    }
  });

  it("keeps only the newest text-read job when a new version is saved", () => {
    const { store, cleanup } = tempStore();
    try {
      const address = "https://canvas.example.edu/files/3";
      save(store, "Draft schedule", address);
      const second = save(store, "Final schedule", address);
      const document = store.getDocument(second.documentId);
      expect(document?.jobs.map((job) => job.id)).toEqual([second.jobId]);
    } finally {
      cleanup();
    }
  });

  it("makes no job for the same bytes saved again, and no empty jobs", () => {
    const { store, cleanup } = tempStore();
    try {
      const first = save(store, "Rubric", "https://canvas.example.edu/files/4");
      const again = save(store, "Rubric", "https://canvas.example.edu/files/4");
      expect(again.jobId).toBeNull();
      const jobs = store.getDocument(first.documentId)?.jobs ?? [];
      expect(jobs).toHaveLength(1);
      expect(jobs.map((job) => job.kind)).toEqual(["text-read"]);
    } finally {
      cleanup();
    }
  });

  it("opens a library saved before job kinds, and reads its jobs as text reads", () => {
    const dir = mkdtempSync(join(tmpdir(), "course-copilot-old-"));
    try {
      mkdirSync(join(dir, "originals"));
      const old = new DatabaseSync(join(dir, "library.sqlite"));
      old.exec(`CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        version_id TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        status TEXT NOT NULL,
        message TEXT
      )`);
      old
        .prepare(
          "INSERT INTO jobs (id, document_id, version_id, attempts, status, message) VALUES ('old-job', 'doc', 'v1', 2, 'failed', 'stopped')",
        )
        .run();
      old.close();

      const store = openStore(dir);
      try {
        expect(store.getJob("old-job")).toMatchObject({
          id: "old-job",
          kind: "text-read",
          status: "failed",
          message: "stopped",
        });
        const saved = save(store, "New file", "https://canvas.example.edu/files/5");
        expect(store.getDocument(saved.documentId)?.jobs[0]?.kind).toBe("text-read");
      } finally {
        store.close();
      }
      // Opening it a second time does not fail on the column already added.
      openStore(dir).close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
