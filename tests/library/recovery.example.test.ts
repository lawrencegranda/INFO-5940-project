import { describe, expect, it } from "vitest";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { tempStore } from "./helpers.ts";

describe("recovery status", () => {
  it("records unsupported and keeps the original across a retry", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: {
          kind: "web",
          address: "https://canvas.example.edu/files/recover",
        },
        bytes: Buffer.from("original"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored || !saved.jobId) {
        throw new Error("expected a job");
      }
      const unsupported: TextExtractor = {
        async read() {
          return {
            status: "unsupported",
            text: "",
            reason: "This file has no text layer.",
          };
        },
      };
      await createJobRunner(store, unsupported).schedule(saved.jobId);
      expect(store.getJob(saved.jobId)?.status).toBe("unsupported");
      const reader: TextExtractor = {
        async read() {
          return { status: "success", text: "recovered text", reason: null };
        },
      };
      await createJobRunner(store, reader).retry(saved.jobId);
      expect(store.getJob(saved.jobId)?.status).toBe("succeeded");
      expect(Buffer.from(store.openBytes(saved.versionId) ?? [])).toEqual(
        Buffer.from("original"),
      );
      expect(store.searchableText(saved.documentId)).toBe("recovered text");
    } finally {
      cleanup();
    }
  });
});
