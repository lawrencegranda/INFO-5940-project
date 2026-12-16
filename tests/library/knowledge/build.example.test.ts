import { describe, expect, it } from "vitest";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import {
  createJobRunner,
  type AfterRead,
  type TextExtractor,
} from "../../../src/library/jobs.ts";
import { buildFacts, modelNotConnected } from "../../../src/library/knowledge/build.ts";
import { readConflicts } from "../../../src/library/knowledge/conflicts.ts";
import type { LibraryStore } from "../../../src/library/store.ts";
import { tempStore } from "../helpers.ts";

const info = { id: "info-5940", title: "INFO 5940" };
const today = new Date().toISOString().slice(0, 10);
const syllabus = "Assignment 2 is due November 20, 2026.\n";

function save(store: LibraryStore, text: string, course: typeof info | null = info) {
  const saved = store.save({
    place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
    bytes: Buffer.from(text),
    course,
    failureReason: null,
    day: today,
  });
  if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
  return saved as typeof saved & { jobId: string };
}

function runner(store: LibraryStore, afterRead: AfterRead, extractor: TextExtractor = textExtractor) {
  return createJobRunner(store, extractor, afterRead);
}

// The hook main.ts passes, with a gateway the test can watch.
function factsHook(store: LibraryStore, gateway = fakeGateway.unavailable()) {
  const results: unknown[] = [];
  const hook: AfterRead = async (documentId, versionId) => {
    results.push(await buildFacts(store, gateway, documentId, versionId));
  };
  return { hook, gateway, results };
}

describe("course facts after a successful read", () => {
  it("saves the facts of a filed document with role unknown", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus);
      const { hook, gateway, results } = factsHook(store);
      await runner(store, hook).schedule(saved.jobId);

      // One passage, and a failed request is retried once here.
      expect(gateway.calls).toHaveLength(2);
      expect(gateway.calls[0].scope).toEqual({ kind: "course", courseId: info.id });
      expect(results).toEqual([
        {
          status: "saved",
          facts: 1,
          rejected: [],
          error: "The local model could not read all sections. Previously verified facts are kept.",
          model: null,
        },
      ]);
      expect(store.listFacts(info.id)).toMatchObject([
        {
          subject: "assignment-2:deadline",
          value: "2026-11-20",
          role: "unknown",
          origin: "rule",
          source: { documentId: saved.documentId, versionId: saved.versionId, passage: 0 },
        },
      ]);
    } finally {
      cleanup();
    }
  });

  it("saves nothing for an unfiled document and does not call the gateway", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus, null);
      const { hook, gateway, results } = factsHook(store);
      await runner(store, hook).schedule(saved.jobId);

      expect(store.getJob(saved.jobId)?.status).toBe("succeeded");
      expect(results).toEqual([{ status: "unfiled" }]);
      expect(gateway.calls).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("keeps the rule facts when the model is not connected", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus);
      await runner(store, async () => {}).schedule(saved.jobId);
      const result = await buildFacts(store, modelNotConnected, saved.documentId, saved.versionId);

      expect(result).toEqual({
        status: "saved",
        facts: 1,
        rejected: [],
        error: "The local model could not read all sections. Previously verified facts are kept.",
        model: null,
      });
      expect(store.listFacts(info.id).map((fact) => fact.value)).toEqual(["2026-11-20"]);
    } finally {
      cleanup();
    }
  });

  it("shows the model's fact error and still saves the rule facts", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus);
      const { hook, results } = factsHook(store, fakeGateway.invalidOutput());
      await runner(store, hook).schedule(saved.jobId);

      expect(results).toEqual([
        expect.objectContaining({
          status: "saved",
          facts: 1,
          error: expect.stringContaining("Facts found without the model are kept."),
        }),
      ]);
      expect(store.listFacts(info.id)).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("does not call the hook when the read fails", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus);
      const failing: TextExtractor = {
        async read() {
          return { status: "failed", text: "", reason: "The file could not be read." };
        },
      };
      const calls: string[] = [];
      await runner(store, async (documentId) => void calls.push(documentId), failing).schedule(
        saved.jobId,
      );

      expect(store.getJob(saved.jobId)?.status).toBe("failed");
      expect(calls).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("leaves the job succeeded when the hook throws", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus);
      await runner(store, async () => {
        throw new Error("boom");
      }).schedule(saved.jobId);

      const job = store.getJob(saved.jobId);
      expect(job?.status).toBe("succeeded");
      expect(job?.message).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("shows the built facts in the conflicts read with nothing left in notBuilt", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, syllabus);
      const { hook } = factsHook(store);
      await runner(store, hook).schedule(saved.jobId);

      const read = readConflicts(store, info.id);
      expect(read).toMatchObject({
        found: true,
        value: {
          results: [{ kind: "applies", claim: { value: "2026-11-20", quote: expect.any(String) } }],
          notBuilt: [],
          factsBuilding: [],
        },
      });
    } finally {
      cleanup();
    }
  });
});

describe("empty builds keep the facts already saved", () => {
  // No rule words name a deadline here ("scheduled for" is not a due word), so
  // only the model can read the date.
  const scheduled = "The final presentation is scheduled for 2026-12-01.\n";

  it("does not wipe the document's facts when the model is away and the new read names no deadline", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, scheduled);
      const first = factsHook(
        store,
        fakeGateway.ok({
          facts: [
            {
              subject: "Final presentation",
              kind: "deadline",
              value: "2026-12-01",
              replaces: null,
              passageId: "0",
            },
          ],
        }),
      );
      await runner(store, first.hook).schedule(saved.jobId);
      expect(store.listFacts(info.id)).toMatchObject([
        { subject: "final-presentation:deadline", value: "2026-12-01", origin: "model" },
      ]);

      // A retry runs with the model away. The read finds no deadline, so the
      // facts already saved stay instead of being replaced by an empty build.
      const second = factsHook(store);
      await second.hook(saved.documentId, saved.versionId);

      expect(second.results).toEqual([
        {
          status: "empty",
          rejected: [],
          error: "The local model could not read all sections. Previously verified facts are kept.",
          model: null,
        },
      ]);
      expect(store.listFacts(info.id)).toMatchObject([
        { subject: "final-presentation:deadline", value: "2026-12-01", origin: "model" },
      ]);
    } finally {
      cleanup();
    }
  });

  it("leaves a first empty build listed for a rebuild instead of marking it done", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, "Welcome to the course.\n");
      const { hook, results } = factsHook(store);
      await runner(store, hook).schedule(saved.jobId);

      expect(results).toEqual([{
        status: "empty",
        rejected: [],
        error: "The local model could not read all sections. Previously verified facts are kept.",
        model: null,
      }]);
      expect(store.listFacts(info.id)).toEqual([]);
      expect(store.listKnowledgeToRebuild(info.id)).toEqual([
        { documentId: saved.documentId, versionId: saved.versionId, facts: true, summary: true },
      ]);
    } finally {
      cleanup();
    }
  });

  it("saves an empty build when the successful read has no citable passages", async () => {
    const calls: Array<Parameters<LibraryStore["saveFacts"]>> = [];
    const store = {
      getDocument: () => ({ id: "doc-1", courseId: info.id, title: "Notes" }),
      listVersions: () => [{ id: "version-1", firstSaved: today }],
      listCitablePassagesWithRead: () => ({ textReadId: "read-1", passages: [] }),
      saveFacts: (...args: Parameters<LibraryStore["saveFacts"]>) => {
        calls.push(args);
        return { saved: true } as const;
      },
    } as unknown as LibraryStore;

    const result = await buildFacts(store, fakeGateway.unavailable(), "doc-1", "version-1");

    expect(result).toEqual({ status: "saved", facts: 0, rejected: [], error: null, model: null });
    expect(calls).toHaveLength(1);
    expect(calls[0][3]).toBe(today);
    expect(calls[0][4]).toBe("read-1");
  });

  it("does not save a build with no successful read", async () => {
    const calls: Array<Parameters<LibraryStore["saveFacts"]>> = [];
    const store = {
      getDocument: () => ({ id: "doc-1", courseId: info.id, title: "Notes" }),
      listVersions: () => [{ id: "version-1", firstSaved: today }],
      listCitablePassagesWithRead: () => ({ textReadId: null, passages: [] }),
      saveFacts: (...args: Parameters<LibraryStore["saveFacts"]>) => {
        calls.push(args);
        return { saved: true } as const;
      },
    } as unknown as LibraryStore;

    const result = await buildFacts(store, fakeGateway.ok({ facts: [] }), "doc-1", "version-1");

    expect(result).toEqual({ status: "empty", rejected: [], error: null, model: null });
    expect(calls).toEqual([]);
  });

  it("leaves a first build listed when every model fact is rejected", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = save(store, scheduled);
      const { hook, results } = factsHook(
        store,
        fakeGateway.ok({
          facts: [
            {
              subject: "Final presentation",
              kind: "deadline",
              value: "2026-12-01",
              replaces: null,
              passageId: "99",
            },
          ],
        }),
      );
      await runner(store, hook).schedule(saved.jobId);

      expect(results).toEqual([
        {
          status: "empty",
          rejected: [expect.objectContaining({})],
          error: null,
          model: expect.any(String),
        },
      ]);
      expect(store.listFacts(info.id)).toEqual([]);
      expect(store.listKnowledgeToRebuild(info.id)[0]?.facts).toBe(true);
    } finally {
      cleanup();
    }
  });
});
