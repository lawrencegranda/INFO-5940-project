import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../../src/library/course-gate.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import { readConflicts } from "../../../src/library/knowledge/conflicts.ts";
import { startLibraryServer } from "../../../src/library/server.ts";
import type { FactDraft, LibraryStore } from "../../../src/library/store.ts";
import { tempStore } from "../helpers.ts";

const info = { id: "info-5940", title: "INFO 5940" };
const other = { id: "info-6000", title: "INFO 6000" };
const today = new Date().toISOString().slice(0, 10);

async function saveAndRead(
  store: LibraryStore,
  name: string,
  text: string,
  course: { id: string; title: string } = info,
) {
  const saved = store.save({
    place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
    bytes: Buffer.from(text),
    course,
    failureReason: null,
    day: today,
  });
  if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
  await createJobRunner(store, textExtractor).schedule(saved.jobId);
  return saved;
}

function deadline(value: string, origin: FactDraft["origin"] = "rule"): FactDraft {
  return {
    subject: "assignment-2:deadline",
    value,
    role: "unknown",
    passage: 0,
    capturedAt: today,
    origin,
  };
}

// The syllabus and an announcement that moves the deadline, both from
// sources whose publisher is unknown (Decision 7).
async function movedDeadline(store: LibraryStore) {
  const syllabus = await saveAndRead(store, "syllabus.txt", "Assignment 2 is due November 20, 2026.\n");
  const announcement = await saveAndRead(
    store,
    "announcement.txt",
    "Assignment 2 is now due November 22, 2026.\n",
  );
  store.saveFacts(syllabus.documentId, syllabus.versionId, [deadline("2026-11-20")], today);
  store.saveFacts(announcement.documentId, announcement.versionId, [deadline("2026-11-22", "model")], today);
  return { syllabus, announcement };
}

describe("conflicts read", () => {
  it("shows a moved deadline from two unknown sources as one conflict with both quotes", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { syllabus, announcement } = await movedDeadline(store);
      const read = readConflicts(store, info.id);

      expect(read.found).toBe(true);
      if (!read.found) return;
      expect(read.value.courseId).toBe(info.id);
      expect(read.value.results).toHaveLength(1);
      const [result] = read.value.results;
      expect(result.kind).toBe("conflict");
      if (result.kind !== "conflict") return;
      expect(result.subject).toBe("assignment-2:deadline");
      expect(
        result.claims
          .map((claim) => ({
            value: claim.value,
            origin: claim.origin,
            quote: claim.quote,
            documentId: claim.source.documentId,
            versionId: claim.source.versionId,
            passage: claim.source.passage,
          }))
          .sort((left, right) => left.value.localeCompare(right.value)),
      ).toEqual([
        {
          value: "2026-11-20",
          origin: "rule",
          quote: expect.stringContaining("due November 20, 2026"),
          documentId: syllabus.documentId,
          versionId: syllabus.versionId,
          passage: 0,
        },
        {
          value: "2026-11-22",
          origin: "model",
          quote: expect.stringContaining("now due November 22, 2026"),
          documentId: announcement.documentId,
          versionId: announcement.versionId,
          passage: 0,
        },
      ]);
      // Facts are built for both documents; their missing summaries do not
      // put them in notBuilt.
      expect(store.listKnowledgeToRebuild(info.id).every((rebuild) => rebuild.summary)).toBe(true);
      expect(read.value.notBuilt).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("lists documents whose facts are not built, so an empty list is not read as no conflicts", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await saveAndRead(store, "syllabus.txt", "Assignment 2 is due November 20, 2026.\n");

      expect(readConflicts(store, info.id)).toEqual({
        found: true,
        value: {
          courseId: info.id,
          results: [],
          notBuilt: [{ documentId: saved.documentId, versionId: saved.versionId }],
          factsBuilding: [],
        },
      });
    } finally {
      cleanup();
    }
  });

  it("never shows another course's facts", async () => {
    const { store, cleanup } = tempStore();
    try {
      await movedDeadline(store);
      const elsewhere = await saveAndRead(store, "other.txt", "Assignment 2 is due December 1, 2026.\n", other);
      store.saveFacts(elsewhere.documentId, elsewhere.versionId, [deadline("2026-12-01")], today);

      const read = readConflicts(store, other.id);
      expect(read.found).toBe(true);
      if (!read.found) return;
      expect(read.value.results).toHaveLength(1);
      expect(read.value.results[0]).toMatchObject({
        kind: "applies",
        claim: { courseId: other.id, value: "2026-12-01" },
      });
      const mine = readConflicts(store, info.id);
      if (!mine.found) throw new Error("expected the course");
      const values = mine.value.results.flatMap((result) =>
        result.kind === "conflict" ? result.claims : [result.claim, ...result.agreeing],
      );
      expect(values.map((claim) => claim.value)).not.toContain("2026-12-01");
    } finally {
      cleanup();
    }
  });

  it("does not find a course the library does not have", () => {
    const { store, cleanup } = tempStore();
    try {
      expect(readConflicts(store, "no-such-course")).toEqual({ found: false });
    } finally {
      cleanup();
    }
  });

  it("serves the same body on the route, and 404 for an unknown course", async () => {
    const { store, cleanup } = tempStore();
    const server = await startLibraryServer(
      { store, gate: createCourseGate(store), jobs: createJobRunner(store, textExtractor) },
      0,
    );
    try {
      await movedDeadline(store);
      const found = await fetch(`http://127.0.0.1:${server.port}/courses/${info.id}/conflicts`);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual(JSON.parse(JSON.stringify(readConflicts(store, info.id))));

      const missing = await fetch(`http://127.0.0.1:${server.port}/courses/no-such-course/conflicts`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ found: false });
    } finally {
      await server.close();
      cleanup();
    }
  });
});
