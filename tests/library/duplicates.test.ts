// Keyword-only duplicate detection (PR 42). All text here is synthetic:
// generated words, no course material. Overlap is shared words divided by the
// smaller word set (`literalOverlap`), so each pair is built to an exact value.
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { textExtractor } from "../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../src/library/gateways/fake.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { buildFacts } from "../../src/library/knowledge/build.ts";
import { literalOverlap } from "../../src/library/rules.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

const courseA = { id: "synthetic-a", title: "Synthetic Course A" };
const courseB = { id: "synthetic-b", title: "Synthetic Course B" };

// Reads the saved bytes back as their text, like a native HTML or text read.
const readsText: TextExtractor = {
  async read(bytes) {
    return { status: "success", text: new TextDecoder().decode(bytes), reason: null };
  },
};

const failsToRead: TextExtractor = {
  async read() {
    return { status: "failed", text: "", reason: "Synthetic read failure." };
  },
};

function words(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}${index}`);
}

// Two texts of 1000 distinct words each that share exactly `shared` words.
function pair(shared: number, tag: string): [string, string] {
  const common = words(`common${tag}x`, shared);
  return [
    [...common, ...words(`left${tag}x`, 1000 - shared)].join(" "),
    [...common, ...words(`right${tag}x`, 1000 - shared)].join(" "),
  ];
}

type Saved = { documentId: string; versionId: string; jobId: string };

function save(
  store: LibraryStore,
  address: string,
  text: string,
  course: { id: string; title: string },
  day: string,
): Saved {
  const saved = store.save({
    place: { kind: "web", address },
    bytes: Buffer.from(text),
    course,
    failureReason: null,
    day,
  });
  if (!saved.stored || !saved.jobId) {
    throw new Error("expected a stored file");
  }
  return { documentId: saved.documentId, versionId: saved.versionId, jobId: saved.jobId };
}

async function saveAndRead(
  store: LibraryStore,
  [left, right]: [string, string],
  options: {
    rightCourse?: { id: string; title: string };
    rightExtractor?: TextExtractor;
  } = {},
): Promise<{ older: Saved; newer: Saved }> {
  const older = save(store, "https://lms.example/files/older", left, courseA, "2026-12-01");
  await createJobRunner(store, readsText).schedule(older.jobId);
  const newer = save(
    store,
    "https://lms.example/files/newer",
    right,
    options.rightCourse ?? courseA,
    "2026-12-02",
  );
  await createJobRunner(store, options.rightExtractor ?? readsText).schedule(newer.jobId);
  return { older, newer };
}

function sameDocumentNotices(store: LibraryStore, courseId: string) {
  const listed = createCourseGate(store).listCourseDocuments(courseId);
  if (!listed.found) {
    return [];
  }
  return listed.value.flatMap((document) =>
    document.notices.filter((notice) => notice.kind.startsWith("same-document")),
  );
}

async function withStore(run: (store: LibraryStore) => Promise<void>): Promise<void> {
  const { store, cleanup } = tempStore();
  try {
    await run(store);
  } finally {
    cleanup();
  }
}

describe("synthetic pairs are built to the intended overlap", () => {
  it.each([
    [997, 0.997],
    [985, 0.985],
    [949, 0.949],
    [900, 0.9],
    [800, 0.8],
    [700, 0.7],
    [500, 0.5],
  ])("%i shared words of 1000 give %f", (shared, expected) => {
    const [left, right] = pair(shared, "check");
    expect(literalOverlap(left, right)).toBeCloseTo(expected, 10);
  });
});

describe("keyword-only duplicates in one course", () => {
  it("merges a pair at or above 0.9: one document, newer version current, both byte copies readable", async () => {
    await withStore(async (store) => {
      const texts = pair(920, "merge");
      const { older, newer } = await saveAndRead(store, texts);
      const gate = createCourseGate(store);
      const listed = gate.listCourseDocuments(courseA.id);
      if (!listed.found) throw new Error("expected the course");
      expect(listed.value).toHaveLength(1);
      const [document] = listed.value;
      expect(document.id).toBe(older.documentId);
      expect(document.currentVersionId).toBe(newer.versionId);
      expect(document.notices.map((notice) => notice.kind)).toContain("same-document");
      const history = gate.readHistory(courseA.id, document.id);
      if (!history.found) throw new Error("expected history");
      expect(history.value.map((version) => version.id).sort()).toEqual(
        [older.versionId, newer.versionId].sort(),
      );
      for (const [version, text] of [
        [older.versionId, texts[0]],
        [newer.versionId, texts[1]],
      ] as const) {
        const original = gate.readOriginal(courseA.id, document.id, version);
        if (!original.found) throw new Error("expected the original bytes");
        expect(new TextDecoder().decode(original.value)).toBe(text);
      }
    });
  });

  it("flags a pair from 0.7 up to 0.9 and keeps both documents", async () => {
    await withStore(async (store) => {
      const { older, newer } = await saveAndRead(store, pair(800, "flag"));
      const listed = createCourseGate(store).listCourseDocuments(courseA.id);
      if (!listed.found) throw new Error("expected the course");
      expect(listed.value.map((document) => document.id).sort()).toEqual(
        [older.documentId, newer.documentId].sort(),
      );
      const flagged = listed.value.find((document) => document.id === newer.documentId);
      expect(flagged?.notices.map((notice) => notice.kind)).toEqual(["same-document-flag"]);
      expect(flagged?.notices[0]?.message).not.toMatch(/score/i);
      expect(sameDocumentNotices(store, courseA.id).map((notice) => notice.kind)).toEqual([
        "same-document-flag",
      ]);
    });
  });

  it("keeps a pair below 0.7 as two documents with no flag", async () => {
    await withStore(async (store) => {
      await saveAndRead(store, pair(500, "apart"));
      const listed = createCourseGate(store).listCourseDocuments(courseA.id);
      if (!listed.found) throw new Error("expected the course");
      expect(listed.value).toHaveLength(2);
      expect(sameDocumentNotices(store, courseA.id)).toEqual([]);
    });
  });

  it.each([
    ["a lecture PDF and its slide deck", 997],
    ["two years of the same recitation", 985],
    ["two versions of a syllabus", 949],
  ])("merges a synthetic pair shaped like %s (%i of 1000 words shared)", async (_label, shared) => {
    await withStore(async (store) => {
      const { older, newer } = await saveAndRead(store, pair(shared, `real${shared}`));
      const listed = createCourseGate(store).listCourseDocuments(courseA.id);
      if (!listed.found) throw new Error("expected the course");
      expect(listed.value).toHaveLength(1);
      expect(listed.value[0]?.id).toBe(older.documentId);
      expect(listed.value[0]?.currentVersionId).toBe(newer.versionId);
    });
  });
});

describe("keyword-only duplicates across courses and failed reads", () => {
  it("never merges or flags the same high-overlap pair in two courses", async () => {
    await withStore(async (store) => {
      await saveAndRead(store, pair(997, "cross"), { rightCourse: courseB });
      for (const course of [courseA, courseB]) {
        const listed = createCourseGate(store).listCourseDocuments(course.id);
        if (!listed.found) throw new Error("expected the course");
        expect(listed.value).toHaveLength(1);
        expect(sameDocumentNotices(store, course.id)).toEqual([]);
      }
    });
  });

  it("does not compare after a failed text read", async () => {
    await withStore(async (store) => {
      const { newer } = await saveAndRead(store, pair(997, "failed"), {
        rightExtractor: failsToRead,
      });
      const listed = createCourseGate(store).listCourseDocuments(courseA.id);
      if (!listed.found) throw new Error("expected the course");
      expect(listed.value).toHaveLength(2);
      expect(sameDocumentNotices(store, courseA.id)).toEqual([]);
      expect(store.getJob(newer.jobId)?.status).toBe("failed");
    });
  });
});

describe("course facts after a same-document comparison", () => {
  it("builds the newer file's deadline on the document that is kept", async () => {
    await withStore(async (store) => {
      const [left, right] = pair(950, "facts");
      const hook = async (documentId: string, versionId: string) => {
        await buildFacts(store, fakeGateway.unavailable(), documentId, versionId);
      };
      const older = save(store, "https://lms.example/files/older.txt", `${left}\n`, courseA, "2026-12-01");
      await createJobRunner(store, textExtractor, hook).schedule(older.jobId);
      const newer = save(
        store,
        "https://lms.example/files/newer.txt",
        `${right}\nAssignment 2 is due November 20, 2026.\n`,
        courseA,
        "2026-12-02",
      );
      await createJobRunner(store, textExtractor, hook).schedule(newer.jobId);
      expect(store.listFacts(courseA.id)).toMatchObject([
        { subject: "assignment-2:deadline", value: "2026-11-20" },
      ]);
    });
  });
});
