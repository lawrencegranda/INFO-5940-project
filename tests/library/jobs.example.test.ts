import { describe, expect, it } from "vitest";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { tempStore } from "./helpers.ts";

describe("library jobs", () => {
  it("tries twice and then records the failure", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/2" },
        bytes: Buffer.from("pdf"),
        course: null,
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored || !saved.jobId) {
        throw new Error("expected a job");
      }
      let calls = 0;
      const extractor: TextExtractor = {
        async read() {
          calls += 1;
          return {
            status: "failed",
            text: "",
            reason: "The reader stopped on page 3.",
          };
        },
      };
      await createJobRunner(store, extractor).schedule(saved.jobId);
      expect(calls).toBe(2);
      expect(store.getJob(saved.jobId)?.status).toBe("failed");
      expect(store.openBytes(saved.versionId)).toBeTruthy();
    } finally {
      cleanup();
    }
  });

  it("reads a partial file once and keeps its reason", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/4" },
        bytes: Buffer.from("pdf"),
        course: null,
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored || !saved.jobId) {
        throw new Error("expected a job");
      }
      let calls = 0;
      const extractor: TextExtractor = {
        async read() {
          calls += 1;
          return {
            status: "partial",
            text: "First pages.",
            reason: "Reading stopped at page 3 of 3.",
            passages: [{ text: "First pages.", location: { kind: "page", page: 1 } }],
          };
        },
      };
      await createJobRunner(store, extractor).schedule(saved.jobId);
      // A partial read laid out the pages it could; a second read would repeat
      // the same work and stop in the same place.
      expect(calls).toBe(1);
      expect(store.getJob(saved.jobId)?.status).toBe("failed");
      expect(store.getJob(saved.jobId)?.message).toContain("Reading stopped at page 3 of 3");
    } finally {
      cleanup();
    }
  });

  it("lets the student retry a failed job", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/3" },
        bytes: Buffer.from("pdf"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored || !saved.jobId) {
        throw new Error("expected a job");
      }
      const failing: TextExtractor = {
        async read() {
          return { status: "failed", text: "", reason: "stopped" };
        },
      };
      const jobs = createJobRunner(store, failing);
      await jobs.schedule(saved.jobId);
      const succeeding: TextExtractor = {
        async read() {
          return { status: "success", text: "full text", reason: null };
        },
      };
      await createJobRunner(store, succeeding).retry(saved.jobId);
      expect(store.getJob(saved.jobId)?.status).toBe("succeeded");
      expect(store.searchableText(saved.documentId)).toBe("full text");
    } finally {
      cleanup();
    }
  });
});
