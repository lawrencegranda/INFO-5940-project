// Keyword-only duplicate detection (PR 42, flag-only after review on PR 45).
// All text here is synthetic: generated words, no course material. Overlap is
// shared words divided by the smaller word set (`literalOverlap`), so each
// pair is built to an exact value.
import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { textExtractor } from "../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../src/library/gateways/fake.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { buildFacts } from "../../src/library/knowledge/build.ts";
import { literalOverlap } from "../../src/library/rules.ts";
import { openStore, type LibraryStore } from "../../src/library/store.ts";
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

function courseDocuments(store: LibraryStore, courseId: string) {
  const listed = createCourseGate(store).listCourseDocuments(courseId);
  if (!listed.found) {
    throw new Error("expected the course");
  }
  return listed.value;
}

function sameDocumentNotices(store: LibraryStore, courseId: string) {
  return courseDocuments(store, courseId).flatMap((document) =>
    document.notices.filter((notice) => notice.kind.startsWith("same-document")),
  );
}

function found(store: LibraryStore, courseId: string, word: string): string[] {
  return createCourseGate(store)
    .search(courseId, word)
    .map((hit) => hit.documentId)
    .sort();
}

// Both documents stay, the newer one carries one review flag, nothing merged,
// and a word that only the older file has still finds the older file.
function expectFlaggedPair(
  store: LibraryStore,
  { older, newer }: { older: Saved; newer: Saved },
  olderOnlyWord: string,
  newerOnlyWord: string | null,
): void {
  const documents = courseDocuments(store, courseA.id);
  expect(documents.map((document) => document.id).sort()).toEqual(
    [older.documentId, newer.documentId].sort(),
  );
  const flagged = documents.find((document) => document.id === newer.documentId);
  expect(flagged?.notices.map((notice) => notice.kind)).toEqual(["same-document-flag"]);
  expect(flagged?.notices[0]?.message).not.toMatch(/score/i);
  expect(sameDocumentNotices(store, courseA.id).map((notice) => notice.kind)).toEqual([
    "same-document-flag",
  ]);
  for (const document of documents) {
    expect(document.currentVersionId).toBe(
      document.id === older.documentId ? older.versionId : newer.versionId,
    );
  }
  expect(found(store, courseA.id, olderOnlyWord)).toEqual([older.documentId]);
  if (newerOnlyWord !== null) {
    expect(found(store, courseA.id, newerOnlyWord)).toEqual([newer.documentId]);
  }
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

describe("keyword-only duplicates in one course: flag only, never merge", () => {
  it("flags a pair at or above 0.9 and keeps both documents separate and searchable", async () => {
    await withStore(async (store) => {
      const saved = await saveAndRead(store, pair(920, "high"));
      expectFlaggedPair(store, saved, "lefthighx0", "righthighx0");
    });
  });

  it("flags a pair from 0.7 up to 0.9 and keeps both documents separate and searchable", async () => {
    await withStore(async (store) => {
      const saved = await saveAndRead(store, pair(800, "band"));
      expectFlaggedPair(store, saved, "leftbandx0", "rightbandx0");
    });
  });

  it("keeps a pair below 0.7 as two documents with no flag", async () => {
    await withStore(async (store) => {
      await saveAndRead(store, pair(500, "apart"));
      expect(courseDocuments(store, courseA.id)).toHaveLength(2);
      expect(sameDocumentNotices(store, courseA.id)).toEqual([]);
    });
  });

  it.each([
    ["a lecture PDF and its slide deck", 997],
    ["two years of the same recitation", 985],
    ["two versions of a syllabus", 949],
  ])("flags, and does not merge, a synthetic pair shaped like %s (%i of 1000 words shared)", async (_label, shared) => {
    await withStore(async (store) => {
      const saved = await saveAndRead(store, pair(shared, `real${shared}`));
      expectFlaggedPair(store, saved, `leftreal${shared}x0`, `rightreal${shared}x0`);
    });
  });
});

describe("review cases from PR 45: different files that share most words", () => {
  it("keeps a short page whose words all appear in a long syllabus separate, flagged and searchable", async () => {
    await withStore(async (store) => {
      const long = words("syllabusx", 1000);
      const short = long.slice(0, 40);
      expect(literalOverlap(long.join(" "), short.join(" "))).toBe(1);
      const saved = await saveAndRead(store, [long.join(" "), short.join(" ")]);
      // Every word of the short page is also in the syllabus, so a syllabus-only
      // word finds the syllabus and a word of the short page finds both.
      expectFlaggedPair(store, saved, "syllabusx999", null);
      expect(found(store, courseA.id, "syllabusx39")).toEqual(
        [saved.older.documentId, saved.newer.documentId].sort(),
      );
    });
  });

  it("keeps two homeworks from the same template separate, flagged and searchable", async () => {
    await withStore(async (store) => {
      const template = words("templatex", 960);
      const first = [...template, ...words("homeworkonex", 40)].join(" ");
      const second = [...template, ...words("homeworktwox", 40)].join(" ");
      expect(literalOverlap(first, second)).toBeCloseTo(0.96, 10);
      const saved = await saveAndRead(store, [first, second]);
      expectFlaggedPair(store, saved, "homeworkonex0", "homeworktwox0");
    });
  });
});

describe("keyword-only duplicates across courses and failed reads", () => {
  it("never compares the same high-overlap pair in two courses", async () => {
    await withStore(async (store) => {
      await saveAndRead(store, pair(997, "cross"), { rightCourse: courseB });
      for (const course of [courseA, courseB]) {
        expect(courseDocuments(store, course.id)).toHaveLength(1);
        expect(sameDocumentNotices(store, course.id)).toEqual([]);
      }
    });
  });

  it("does not compare after a failed text read", async () => {
    await withStore(async (store) => {
      const { newer } = await saveAndRead(store, pair(997, "failed"), {
        rightExtractor: failsToRead,
      });
      expect(courseDocuments(store, courseA.id)).toHaveLength(2);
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

  it("deduplicates same-document-flag notices on repeated saves and supports manual merge + dismiss", async () => {
    await withStore(async (store) => {
      const [left, right] = pair(900, "dedupe");
      // Save a failed older version on `first` before its succeeded version to verify jobs are reassigned.
      const failedCopy = save(
        store,
        "https://lms.example/courses/1",
        `${left}\nfailed first\n`,
        courseA,
        "2026-11-30",
      );
      await createJobRunner(store, failsToRead).schedule(failedCopy.jobId);
      expect(store.getJob(failedCopy.jobId)?.status).toBe("failed");

      const first = save(store, "https://lms.example/courses/1", `${left}\n`, courseA, "2026-12-01");
      await createJobRunner(store, textExtractor).schedule(first.jobId);

      const second = save(store, "https://lms.example/courses/1/assignments", `${right}\n`, courseA, "2026-12-02");
      await createJobRunner(store, textExtractor).schedule(second.jobId);

      // Re-saving the second URL creates a second version/job and runs compareWithinCourse again.
      const secondAgain = save(
        store,
        "https://lms.example/courses/1/assignments",
        `${right}\nupdated\n`,
        courseA,
        "2026-12-03",
      );
      await createJobRunner(store, textExtractor).schedule(secondAgain.jobId);

      const flagged = store.getDocument(second.documentId);
      expect(flagged?.notices.filter((n) => n.kind === "same-document-flag")).toHaveLength(1);

      const candidates = store.findMergeCandidates(courseA.id, second.documentId);
      expect(candidates).toHaveLength(1);
      expect(candidates[0]?.documentId).toBe(first.documentId);
      expect(candidates[0]?.overlap).toBeGreaterThanOrEqual(0.7);
      expect(candidates[0]?.currentVersionId).toBe(first.versionId);

      // Stale version validation rejects before mutating.
      expect(
        store.mergeInto(
          second.documentId,
          first.documentId,
          "Should not merge.",
          {
            keepTargetCurrent: true,
            clearSameDocumentFlags: true,
            validate: {
              courseId: courseA.id,
              expectedTargetVersionId: "wrong-version",
              expectedSourceVersionId: first.versionId,
            },
          },
        ),
      ).toMatchObject({ ok: false, reason: "stale" });

      // Wrong course validation returns not-found.
      expect(
        store.mergeInto(
          second.documentId,
          first.documentId,
          "Should not merge.",
          {
            keepTargetCurrent: true,
            clearSameDocumentFlags: true,
            validate: {
              courseId: "other-course",
              expectedTargetVersionId: secondAgain.versionId,
              expectedSourceVersionId: first.versionId,
            },
          },
        ),
      ).toEqual({ ok: false, reason: "not-found" });

      // Merging first into second keeps second current, moves first's place/versions/jobs, and clears the flag.
      const mergeResult = store.mergeInto(
        second.documentId,
        first.documentId,
        "This file was combined with a matching saved file. Both saved links and versions are kept here.",
        {
          keepTargetCurrent: true,
          clearSameDocumentFlags: true,
          validate: {
            courseId: courseA.id,
            expectedTargetVersionId: secondAgain.versionId,
            expectedSourceVersionId: first.versionId,
          },
        },
      );
      expect(mergeResult).toEqual({ ok: true });
      expect(store.getDocument(first.documentId)).toBeNull();
      expect(store.getJob(failedCopy.jobId)?.documentId).toBe(second.documentId);
      const merged = store.getDocument(second.documentId);
      expect(merged?.places.map((p) => p.label).sort()).toEqual([
        "https://lms.example/courses/1",
        "https://lms.example/courses/1/assignments",
      ]);
      expect(merged?.currentVersionId).toBe(secondAgain.versionId);
      expect(merged?.notices.map((n) => n.kind)).toEqual(["same-document"]);

      // Dismissing removes notices of the given kind.
      expect(store.dismissNotice(courseA.id, second.documentId, "same-document")).toBe(true);
      expect(store.getDocument(second.documentId)?.notices).toEqual([]);
    });
  });

  it("preserves compatible metadata on merge and keeps same-document-flag when a third candidate remains", async () => {
    await withStore(async (store) => {
      const [left, right] = pair(900, "threeway");
      const doc1 = save(store, "https://lms.example/1", `${left}\n`, courseA, "2026-12-01");
      const doc2 = save(store, "https://lms.example/2", `${right}\n`, courseA, "2026-12-02");
      const doc3 = save(store, "https://lms.example/3", `${right} extra\n`, courseA, "2026-12-03");
      const runner = createJobRunner(store, textExtractor);
      await runner.schedule(doc1.jobId);
      await runner.schedule(doc2.jobId);
      await runner.schedule(doc3.jobId);

      store.updateMetadata(doc1.documentId, {
        title: "Edited Source Title",
        folder: "Lectures",
        tags: ["week-1"],
        authorityNote: "Instructor posted",
        course: courseA,
        expectedRevision: 1,
      });

      // Merging doc1 into doc3 preserves doc1's metadata on untitled doc3, and keeps doc3's flag because doc2 still matches.
      const res = store.mergeInto(
        doc3.documentId,
        doc1.documentId,
        "Combined",
        {
          keepTargetCurrent: true,
          clearSameDocumentFlags: true,
          validate: {
            courseId: courseA.id,
            expectedTargetVersionId: doc3.versionId,
            expectedSourceVersionId: doc1.versionId,
            expectedTargetRevision: 1,
            expectedSourceRevision: 2,
          },
        },
      );
      expect(res).toEqual({ ok: true });
      const survivor = store.getDocument(doc3.documentId);
      expect(survivor?.documentTitle).toBe("Edited Source Title");
      expect(survivor?.folder).toBe("Lectures");
      expect(survivor?.tags).toEqual(["week-1"]);
      expect(survivor?.authorityNote).toBe("Instructor posted");
      expect(survivor?.notices.some((n) => n.kind === "same-document-flag")).toBe(true);
    });
  });

  it("keeps current version's job status after merge and dismisses notices after moving courses", async () => {
    await withStore(async (store) => {
      const [left, right] = pair(900, "jobmove");
      const target = save(store, "https://lms.example/target", `${left}\n`, courseA, "2026-12-01");
      await createJobRunner(store, textExtractor).schedule(target.jobId);

      // Source has an older succeeded version and a newer failed job inserted AFTER target's job.
      const source = save(store, "https://lms.example/source", `${right}\n`, courseA, "2026-12-02");
      await createJobRunner(store, textExtractor).schedule(source.jobId);
      const newerFailedOnSource = save(store, "https://lms.example/source", `${right}\nfail\n`, courseA, "2026-12-03");
      await createJobRunner(store, failsToRead).schedule(newerFailedOnSource.jobId);
      // Re-save target-compatible text on source? No, let's test source's failed job inserted last by keeping source's current version valid:
      const sourceRestored = save(store, "https://lms.example/source", `${right}\nrestored\n`, courseA, "2026-12-04");
      await createJobRunner(store, textExtractor).schedule(sourceRestored.jobId);

      // Even if source's job was inserted after target's job, target's view keeps target's current version job.
      const res = store.mergeInto(target.documentId, source.documentId, "Combined", {
        keepTargetCurrent: true,
        clearSameDocumentFlags: true,
      });
      expect(res).toEqual({ ok: true });
      const merged = store.getDocument(target.documentId);
      expect(merged?.jobs.find((j) => j.kind === "text-read")?.id).toBe(target.jobId);

      // Flag -> move to courseB -> dismiss under courseB.
      store.flagPair(courseA.id, target.documentId, "Duplicate warning.");
      store.updateMetadata(target.documentId, {
        title: "Moved",
        folder: "",
        tags: [],
        authorityNote: "",
        course: courseB,
        expectedRevision: merged!.revision,
      });
      expect(store.dismissNotice(courseB.id, target.documentId, "same-document-flag")).toBe(true);
      expect(store.getDocument(target.documentId)?.notices.filter((n) => n.kind === "same-document-flag")).toEqual([]);
    });
  });

  it("rejects self-merges and resolves conflicting metadata only with explicit choices", async () => {
    await withStore(async (store) => {
      const [left, right] = pair(900, "metaconflict");
      const doc1 = save(store, "https://lms.example/mc1", `${left}\n`, courseA, "2026-12-01");
      const doc2 = save(store, "https://lms.example/mc2", `${right}\n`, courseA, "2026-12-02");
      const runner = createJobRunner(store, textExtractor);
      await runner.schedule(doc1.jobId);
      await runner.schedule(doc2.jobId);

      // Self-merge is rejected without mutating rows.
      expect(store.mergeInto(doc1.documentId, doc1.documentId, "Self")).toEqual({
        ok: false,
        reason: "not-found",
      });
      expect(store.getDocument(doc1.documentId)).not.toBeNull();

      store.updateMetadata(doc1.documentId, {
        title: "Target Title",
        folder: "Target Folder",
        tags: [],
        authorityNote: "Target Note",
        course: courseA,
        expectedRevision: 1,
      });
      store.updateMetadata(doc2.documentId, {
        title: "Source Title",
        folder: "Source Folder",
        tags: [],
        authorityNote: "Source Note",
        course: courseA,
        expectedRevision: 1,
      });

      // Validated merge without choices rejects as stale.
      expect(
        store.mergeInto(doc1.documentId, doc2.documentId, "Conflict", {
          keepTargetCurrent: true,
          clearSameDocumentFlags: true,
          validate: {
            courseId: courseA.id,
            expectedTargetVersionId: doc1.versionId,
            expectedSourceVersionId: doc2.versionId,
            expectedTargetRevision: 2,
            expectedSourceRevision: 2,
          },
        }),
      ).toMatchObject({ ok: false, reason: "stale" });

      // Explicit choices apply cleanly.
      expect(
        store.mergeInto(doc1.documentId, doc2.documentId, "Resolved", {
          keepTargetCurrent: true,
          clearSameDocumentFlags: true,
          metadataChoices: { title: "source", folder: "target", authorityNote: "source" },
          validate: {
            courseId: courseA.id,
            expectedTargetVersionId: doc1.versionId,
            expectedSourceVersionId: doc2.versionId,
            expectedTargetRevision: 2,
            expectedSourceRevision: 2,
          },
        }),
      ).toEqual({ ok: true });
      const merged = store.getDocument(doc1.documentId);
      expect(merged?.documentTitle).toBe("Source Title");
      expect(merged?.folder).toBe("Target Folder");
      expect(merged?.authorityNote).toBe("Source Note");
    });
  });

  it("does not restore a dismissed warning when a merged historical version finishes reading", async () => {
    await withStore(async (store) => {
      const [left, right] = pair(900, "delayed");
      const sourceAddress = "https://lms.example/delayed/source";
      const runner = createJobRunner(store, readsText);
      const source = save(store, sourceAddress, left, courseA, "2026-12-01");
      await runner.schedule(source.jobId);

      const pending = save(store, sourceAddress, `${left} pending`, courseA, "2026-12-02");
      let resumeRead = () => {};
      const readGate = new Promise<void>((resolve) => {
        resumeRead = resolve;
      });
      const delayedRunner = createJobRunner(store, {
        async read(bytes) {
          await readGate;
          return readsText.read(bytes);
        },
      });
      const delayed = delayedRunner.schedule(pending.jobId);
      try {
        expect(store.save({
          place: { kind: "web", address: sourceAddress },
          bytes: Buffer.from(left),
          course: courseA,
          failureReason: null,
          day: "2026-12-03",
        })).toMatchObject({ versionId: source.versionId, jobId: null });

        const third = save(store, "https://lms.example/delayed/third", `${right} third`, courseA, "2026-12-04");
        const target = save(store, "https://lms.example/delayed/target", right, courseA, "2026-12-05");
        await runner.schedule(third.jobId);
        await runner.schedule(target.jobId);
        expect(store.mergeInto(target.documentId, source.documentId, "Combined", {
          keepTargetCurrent: true,
          clearSameDocumentFlags: true,
        })).toEqual({ ok: true });
        expect(store.dismissNotice(courseA.id, target.documentId, "same-document-flag")).toBe(true);
        resumeRead();
        await delayed;
        expect(store.getJob(pending.jobId)).toMatchObject({
          documentId: target.documentId,
          status: "succeeded",
        });
        expect(store.findMergeCandidates(courseA.id, target.documentId)).toHaveLength(1);
        expect(store.getDocument(target.documentId)?.notices.map((notice) => notice.kind)).toEqual([
          "same-document",
        ]);
      } finally {
        resumeRead();
        await delayed;
      }
    });
  });

  it("stores and displays one warning per document across different warning wording", () => {
    const dir = mkdtempSync(join(tmpdir(), "dup-notice-"));
    const store = openStore(dir);
    try {
      const saved = save(store, "https://lms.example/courses/1", "alpha beta gamma", courseA, "2026-12-01");
      store.flagPair(courseA.id, saved.documentId, "Duplicate warning.");
      store.flagPair(courseA.id, saved.documentId, "Possible match.");
      const db = new DatabaseSync(join(dir, "library.sqlite"));
      const row = db
        .prepare("SELECT COUNT(*) AS count FROM notices WHERE document_id = ? AND kind = 'same-document-flag'")
        .get(saved.documentId) as { count: number };
      expect(row.count).toBe(1);
      db.prepare("INSERT INTO notices (id, course_id, document_id, kind, message) VALUES (?, ?, ?, ?, ?)")
        .run("legacy-notice", courseA.id, saved.documentId, "same-document-flag", "Older warning wording.");
      db.close();
      expect(store.getDocument(saved.documentId)?.notices).toEqual([
        { kind: "same-document-flag", message: "Duplicate warning." },
      ]);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
