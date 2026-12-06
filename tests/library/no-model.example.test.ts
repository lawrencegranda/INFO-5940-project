import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import {
  createJobRunner,
  extractionNotConnected,
  semanticScoreMissing,
} from "../../src/library/jobs.ts";
import { tempStore } from "./helpers.ts";

describe("library use without a model", () => {
  it("saves and reads a course file while extraction fails and no semantic score exists", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: {
          kind: "web",
          address: "https://canvas.example.edu/files/offline",
        },
        bytes: Buffer.from("saved without a model"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored || !saved.jobId) {
        throw new Error("expected a stored file");
      }
      await createJobRunner(
        store,
        extractionNotConnected,
        semanticScoreMissing,
      ).schedule(saved.jobId);
      const gate = createCourseGate(store);
      expect(gate.listCourses().map((course) => course.id)).toEqual([
        "info-5940",
      ]);
      expect(gate.readDocument("info-5940", saved.documentId).found).toBe(true);
      expect(
        gate.readOriginal("info-5940", saved.documentId, saved.versionId).found,
      ).toBe(true);
      expect(store.getJob(saved.jobId)?.status).toBe("failed");
    } finally {
      cleanup();
    }
  });
});
