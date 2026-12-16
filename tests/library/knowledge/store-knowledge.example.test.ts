import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { buildFacts, modelNotConnected } from "../../../src/library/knowledge/build.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import type { FactDraft, LibraryStore } from "../../../src/library/store.ts";
import { tempStore } from "../helpers.ts";

const info = { id: "info-5940", title: "INFO 5940" };
const ml = { id: "cs-4780", title: "CS 4780" };
const syllabusPdf = readFileSync(new URL("../extraction/fixtures/syllabus.pdf", import.meta.url));
const address = "https://canvas.example.edu/files/syllabus.pdf";

const deadline: FactDraft = {
  subject: "homework-3:deadline",
  value: "2026-12-11",
  role: "instructor",
  passage: 0,
  capturedAt: "2026-12-07",
  origin: "rule",
};

async function savedAndRead(
  store: LibraryStore,
  course: typeof info | null = info,
  bytes: Uint8Array = syllabusPdf,
  addressForSave: string = address,
) {
  const saved = store.save({
    place: { kind: "web", address: addressForSave },
    bytes: Buffer.from(bytes),
    course,
    failureReason: null,
    day: "2026-12-07",
  });
  if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
  // Extraction uses the current UTC day. Keep it on the fixture day so the
  // same-day ordering examples also hold after midnight or on another date.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  try {
    await createJobRunner(store, textExtractor).schedule(saved.jobId);
  } finally {
    vi.useRealTimers();
  }
  return saved;
}

function moveTo(store: LibraryStore, documentId: string, course: typeof info) {
  const document = store.getDocument(documentId);
  if (!document) throw new Error("expected a document");
  const moved = store.updateMetadata(documentId, {
    title: document.documentTitle,
    folder: document.folder,
    tags: document.tags,
    authorityNote: document.authorityNote,
    course,
    expectedRevision: document.revision,
  });
  expect(moved.kind).toBe("ok");
}

describe("course facts in the store", () => {
  it("saves facts and reads them back inside the course with their passage", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      expect(store.saveFacts(saved.documentId, saved.versionId, [deadline], "2026-12-07")).toEqual({
        saved: true,
      });
      const [fact] = store.listFacts("info-5940");
      expect(fact).toMatchObject({
        courseId: "info-5940",
        subject: "homework-3:deadline",
        value: "2026-12-11",
        role: "instructor",
        source: { documentId: saved.documentId, versionId: saved.versionId, passage: 0 },
        quote: "INFO 5940 Syllabus\nHomework 3 is due Friday, December 11.\n",
        origin: "rule",
      });
      expect(fact).not.toHaveProperty("replaces");
    } finally {
      cleanup();
    }
  });

  it("returns nothing for another course", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      store.saveFacts(saved.documentId, saved.versionId, [deadline], "2026-12-07");
      expect(store.listFacts("cs-4780")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("refuses facts for an unfiled file", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store, null);
      expect(store.saveFacts(saved.documentId, saved.versionId, [deadline], "2026-12-07")).toEqual({
        saved: false,
        reason: "Unfiled files get no course facts or summaries.",
      });
    } finally {
      cleanup();
    }
  });

  it("refuses a fact that cites a passage that is not stored", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      const result = store.saveFacts(
        saved.documentId,
        saved.versionId,
        [deadline, { ...deadline, passage: 9 }],
        "2026-12-07",
      );
      expect(result).toEqual({ saved: false, reason: "A fact cites passage 9, which is not stored." });
      expect(store.listFacts("info-5940")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("replaces a document's earlier facts when they are saved again", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      store.saveFacts(saved.documentId, saved.versionId, [deadline], "2026-12-07");
      const exam = { ...deadline, subject: "final-exam:room", value: "Gates G01", passage: 1 };
      store.saveFacts(saved.documentId, saved.versionId, [exam], "2026-12-08");
      expect(store.listFacts("info-5940").map((fact) => fact.subject)).toEqual(["final-exam:room"]);
    } finally {
      cleanup();
    }
  });

  it("keeps the wording the page used next to the key", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      store.saveFacts(
        saved.documentId,
        saved.versionId,
        [{ ...deadline, label: "Homework 3" }],
        "2026-12-07",
      );
      const [fact] = store.listFacts("info-5940");
      expect(fact).toMatchObject({ subject: "homework-3:deadline", label: "Homework 3" });
    } finally {
      cleanup();
    }
  });

  it("saves an empty label when the caller has only a key", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      const { label, ...withoutLabel } = deadline;
      expect(label).toBeUndefined();
      store.saveFacts(saved.documentId, saved.versionId, [withoutLabel], "2026-12-07");
      expect(store.listFacts("info-5940")[0]?.label).toBe("");
    } finally {
      cleanup();
    }
  });
});

describe("the saved item menu", () => {
  it("lists each item once with its newest wording, newest first", async () => {
    const { store, cleanup } = tempStore();
    try {
      const first = await savedAndRead(store);
      store.saveFacts(
        first.documentId,
        first.versionId,
        [
          { ...deadline, label: "Homework 3", capturedAt: "2026-12-01" },
          { ...deadline, subject: "final-project:deadline", label: "Final project", capturedAt: "2026-12-02" },
        ],
        "2026-12-07",
      );
      const second = await savedAndRead(
        store,
        info,
        new Uint8Array([...syllabusPdf, ...Buffer.from("\n% second\n")]),
        "https://canvas.example.edu/files/second.pdf",
      );
      // The same item written another way, saved later, is still one entry.
      store.saveFacts(
        second.documentId,
        second.versionId,
        [{ ...deadline, label: "HW3", capturedAt: "2026-12-03" }],
        "2026-12-08",
      );
      const menu = store.listItemLabels("info-5940");
      expect(menu.map((item) => `${item.key}=${item.label}`)).toEqual([
        "homework-3=HW3",
        "final-project=Final project",
      ]);
      expect(store.listItemLabels("cs-4780")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("honours the limit", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      store.saveFacts(
        saved.documentId,
        saved.versionId,
        [
          { ...deadline, label: "Homework 3" },
          { ...deadline, subject: "final-project:deadline", label: "Final project" },
        ],
        "2026-12-07",
      );
      expect(store.listItemLabels("info-5940", 1)).toHaveLength(1);
    } finally {
      cleanup();
    }
  });
});

describe("document summaries in the store", () => {
  it("saves a summary with the passages it used and reads it inside the course", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      const draft = { text: "Homework 3 and the final exam room.", passages: [0, 1], model: "gemma3:4b" };
      expect(store.saveSummary(saved.documentId, saved.versionId, draft, "2026-12-07")).toEqual({
        saved: true,
      });
      expect(store.getSummary("info-5940", saved.documentId)).toEqual({
        ...draft,
        documentId: saved.documentId,
        versionId: saved.versionId,
        createdOn: "2026-12-07",
      });
      expect(store.getSummary("cs-4780", saved.documentId)).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("refuses a summary with no cited passages or a missing one", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      for (const passages of [[], [5]]) {
        expect(
          store.saveSummary(saved.documentId, saved.versionId, { text: "x", passages, model: "m" }, "2026-12-07"),
        ).toEqual({ saved: false, reason: "A summary must cite passages that are stored." });
      }
    } finally {
      cleanup();
    }
  });
});

describe("rebuilding facts and summaries", () => {
  it("lists a newly read document until both its facts and summary are built", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      expect(store.listKnowledgeToRebuild("info-5940")).toEqual([
        { documentId: saved.documentId, versionId: saved.versionId, facts: true, summary: true },
      ]);
      store.saveFacts(saved.documentId, saved.versionId, [], "2026-12-07");
      expect(store.listKnowledgeToRebuild("info-5940")).toEqual([
        { documentId: saved.documentId, versionId: saved.versionId, facts: false, summary: true },
      ]);
      store.saveSummary(saved.documentId, saved.versionId, { text: "s", passages: [0], model: "m" }, "2026-12-07");
      expect(store.listKnowledgeToRebuild("info-5940")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("removes a moved document's facts and summary from the old course and marks them for rebuilding", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      store.saveFacts(saved.documentId, saved.versionId, [deadline], "2026-12-07");
      store.saveSummary(saved.documentId, saved.versionId, { text: "s", passages: [0], model: "m" }, "2026-12-07");

      moveTo(store, saved.documentId, ml);

      expect(store.listFacts("info-5940")).toEqual([]);
      expect(store.getSummary("info-5940", saved.documentId)).toBeNull();
      expect(store.listFacts("cs-4780")).toEqual([]);
      expect(store.listKnowledgeToRebuild("cs-4780")).toEqual([
        { documentId: saved.documentId, versionId: saved.versionId, facts: true, summary: true },
      ]);
      expect(store.listKnowledgeToRebuild("info-5940")).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("hides facts of an older version and marks the new version for rebuilding", async () => {
    const { store, cleanup } = tempStore();
    try {
      const first = await savedAndRead(store);
      store.saveFacts(first.documentId, first.versionId, [deadline], "2026-12-07");
      store.saveSummary(first.documentId, first.versionId, { text: "s", passages: [0], model: "m" }, "2026-12-07");

      const revised = new TextEncoder().encode("Homework 3 is now due Monday, December 14.");
      const second = await savedAndRead(store, info, revised);
      expect(second.documentId).toBe(first.documentId);
      expect(second.versionId).not.toBe(first.versionId);

      expect(store.listFacts("info-5940")).toEqual([]);
      expect(store.getSummary("info-5940", first.documentId)).toBeNull();
      expect(store.listKnowledgeToRebuild("info-5940")).toEqual([
        { documentId: first.documentId, versionId: second.versionId, facts: true, summary: true },
      ]);
      expect(store.saveFacts(first.documentId, first.versionId, [deadline], "2026-12-08")).toEqual({
        saved: false,
        reason: "The version is not the document's current version.",
      });
    } finally {
      cleanup();
    }
  });

  it("picks the later of two successful reads made on the same day", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      // The job runner dates its read with the real day, so these reads use it too.
      const today = new Date().toISOString().slice(0, 10);
      const later = { text: "Read again today.\n", location: { kind: "page" as const, page: 1 } };
      // Several same-day reads, so a random-id order would fail most runs.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        store.recordExtraction(
          saved.versionId,
          { status: "success", text: later.text, reason: null, passages: [later] },
          today,
        );
      }
      store.recordExtraction(
        saved.versionId,
        {
          status: "success",
          text: "Last read today.\n",
          reason: null,
          passages: [{ text: "Last read today.\n", location: { kind: "page", page: 1 } }],
        },
        today,
      );
      expect(store.listCitablePassages(saved.versionId)).toEqual([
        { text: "Last read today.\n", location: { kind: "page", page: 1 } },
      ]);
    } finally {
      cleanup();
    }
  });

  it("cites the latest successful read when a version was read twice", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      // A later read on the job runner's real day; the same day is ordered by insertion.
      const today = new Date().toISOString().slice(0, 10);
      store.recordExtraction(
        saved.versionId,
        {
          status: "success",
          text: "Only one page now.\n",
          reason: null,
          passages: [{ text: "Only one page now.\n", location: { kind: "page", page: 1 } }],
        },
        today,
      );
      expect(store.listCitablePassages(saved.versionId)).toEqual([
        { text: "Only one page now.\n", location: { kind: "page", page: 1 } },
      ]);
      expect(store.saveFacts(saved.documentId, saved.versionId, [{ ...deadline, passage: 1 }], today))
        .toMatchObject({ saved: false });
    } finally {
      cleanup();
    }
  });

  it("rejects saving facts when expectedTextReadId no longer matches after re-extraction", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = await savedAndRead(store);
      const { textReadId } = store.listCitablePassagesWithRead(saved.versionId);
      expect(textReadId).toBeTruthy();
      const today = new Date().toISOString().slice(0, 10);
      store.recordExtraction(
        saved.versionId,
        {
          status: "success",
          text: "Homework 3 is due December 11.\n",
          reason: null,
          passages: [{ text: "Homework 3 is due December 11.\n", location: { kind: "page", page: 1 } }],
        },
        today,
      );
      expect(store.saveFacts(saved.documentId, saved.versionId, [deadline], today, textReadId)).toEqual({
        saved: false,
        reason: "The document's extracted text changed before facts were saved.",
      });
      expect(store.listFacts("info-5940")).toEqual([]);

      // Also verify buildFacts rejects when a re-read occurs while drafting facts.
      const racingGateway = {
        async generate() {
          store.recordExtraction(
            saved.versionId,
            {
              status: "success",
              text: "Homework 3 is due Friday, December 11.\n",
              reason: null,
              passages: [{ text: "Homework 3 is due Friday, December 11.\n", location: { kind: "page", page: 1 } }],
            },
            today,
          );
          return modelNotConnected.generate({} as never);
        },
      };
      const built = await buildFacts(store, racingGateway, saved.documentId, saved.versionId, today);
      expect(built).toEqual({
        status: "refused",
        reason: "The document's extracted text changed before facts were saved.",
      });
    } finally {
      cleanup();
    }
  });
});
