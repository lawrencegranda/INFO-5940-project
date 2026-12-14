import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import {
  createJobRunner,
  extractionNotConnected,
} from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { tempStore } from "./helpers.ts";

const place = {
  kind: "web" as const,
  address: "https://canvas.example.edu/files/meta",
};

describe("metadata edits", () => {
  it("changes labels and moves the course without rewriting the bytes", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place,
        bytes: Buffer.from("original bytes"),
        course: { id: "old-course", title: "Old" },
        failureReason: null,
        day: "2026-12-01",
      });
      if (!saved.stored) {
        throw new Error("expected a stored file");
      }
      const updated = store.updateMetadata(saved.documentId, {
        expectedRevision: 1,
        title: "Week 1 syllabus",
        folder: "Lectures",
        tags: ["deadline", " deadline ", ""],
        authorityNote: "Student label only",
        course: { id: "info-5940", title: "INFO 5940" },
      });
      if (updated.kind !== "ok") {
        throw new Error("expected the edit to succeed");
      }
      expect(updated.document.revision).toBe(2);
      expect(updated.document.courseId).toBe("info-5940");
      expect(updated.document.tags).toEqual(["deadline"]);
      expect(Buffer.from(store.openBytes(saved.versionId) ?? [])).toEqual(
        Buffer.from("original bytes"),
      );
      expect(
        store.listVersions(saved.documentId).map((version) => version.id),
      ).toEqual([saved.versionId]);
      const gate = createCourseGate(store);
      expect(gate.readDocument("old-course", saved.documentId)).toEqual({
        found: false,
      });
      expect(gate.readDocument("info-5940", saved.documentId).found).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("rejects a stale revision and an unfile that still has a folder", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place,
        bytes: Buffer.from("bytes"),
        course: { id: "info-5940", title: "INFO 5940" },
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored) {
        throw new Error("expected a stored file");
      }
      expect(
        store.updateMetadata(saved.documentId, {
          expectedRevision: 4,
          title: "Nope",
          folder: "",
          tags: [],
          authorityNote: "",
          course: { id: "info-5940", title: "INFO 5940" },
        }).kind,
      ).toBe("conflict");
      expect(store.getDocument(saved.documentId)?.documentTitle).toBe("");
      expect(
        store.updateMetadata(saved.documentId, {
          expectedRevision: 1,
          title: "Inbox",
          folder: "Lectures",
          tags: [],
          authorityNote: "",
          course: null,
        }).kind,
      ).toBe("invalid");
      const unfiled = store.updateMetadata(saved.documentId, {
        expectedRevision: 1,
        title: "Inbox",
        folder: "",
        tags: ["keep"],
        authorityNote: "note",
        course: null,
      });
      if (unfiled.kind !== "ok") {
        throw new Error("expected the unfile to succeed");
      }
      expect(unfiled.document.courseId).toBeNull();
      expect(createCourseGate(store).listInbox()).toHaveLength(1);
      expect(
        createCourseGate(store).readDocument("info-5940", saved.documentId),
      ).toEqual({ found: false });
    } finally {
      cleanup();
    }
  });

  it("rejects a request that leaves out a field", async () => {
    const { store, cleanup } = tempStore();
    const server = await startLibraryServer(
      {
        store,
        gate: createCourseGate(store),
        jobs: createJobRunner(store, extractionNotConnected),
      },
      0,
    );
    try {
      const saved = store.save({
        place,
        bytes: Buffer.from("bytes"),
        course: null,
        failureReason: null,
        day: "2026-12-05",
      });
      if (!saved.stored) {
        throw new Error("expected a stored file");
      }
      const response = await fetch(
        `http://127.0.0.1:${server.port}/documents/${saved.documentId}/metadata`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ expectedRevision: 1, title: "Only title" }),
        },
      );
      expect(response.status).toBe(400);
      expect(store.getDocument(saved.documentId)?.revision).toBe(1);
    } finally {
      await server.close();
      cleanup();
    }
  });
});
