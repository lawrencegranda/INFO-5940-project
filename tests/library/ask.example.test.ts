import { describe, expect, it } from "vitest";
import { createAsk } from "../../src/library/ask.ts";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course, PassageDraft } from "../../src/library/domain.ts";
import type { GatewayRequest } from "../../src/library/gateways/contracts.ts";
import { fakeGateway } from "../../src/library/gateways/fake.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

const info: Course = { id: "info-5940", title: "INFO 5940" };
const cs: Course = { id: "cs-4780", title: "CS 4780" };
let files = 0;

function addDocument(store: LibraryStore, text: string, course: Course = info) {
  files += 1;
  const saved = store.save({
    place: {
      kind: "web",
      address: `https://canvas.example.edu/${course.id}/${files}`,
    },
    bytes: Buffer.from(`${files}:${text}`),
    course,
    failureReason: null,
    day: "2026-12-10",
  });
  if (!saved.stored) {
    throw new Error("Expected the file to be stored.");
  }
  const passage: PassageDraft = {
    text,
    location: { kind: "page", page: 1 },
  };
  store.recordExtraction(
    saved.versionId,
    { status: "success", text, passages: [passage], reason: null },
    "2026-12-10",
  );
  const read = store.selectedRead(saved.documentId);
  if (!read) {
    throw new Error("Expected a selected read.");
  }
  return { saved, passageId: read.passages[0]?.passageId ?? "" };
}

const idle: TextExtractor = {
  async read() {
    return { status: "failed", text: "", reason: "not used" };
  },
};

describe("Ask", () => {
  it("cites only a passage that was fetched", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { passageId } = addDocument(store, "The draft is due Monday.");
      const ask = createAsk(
        store,
        fakeGateway.ok({ text: "Monday.", passageIds: [passageId] }),
      );
      const result = await ask.ask(info.id, "q-1", "draft Monday");
      expect(result).toMatchObject({
        status: "answer",
        questionId: "q-1",
        text: "Monday.",
        model: "fake-model",
      });
      if (!("citations" in result)) {
        throw new Error("Expected citations.");
      }
      expect(result.citations).toHaveLength(1);
      expect(result.citations[0]?.passageId).toBe(passageId);
    } finally {
      cleanup();
    }
  });

  it("returns no evidence when the course has no matching text", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const ask = createAsk(
        store,
        fakeGateway.ok({ text: "no", passageIds: [] }),
      );
      const result = await ask.ask(info.id, "q-2", "Where is the exam?");
      expect(result).toEqual({ status: "no-evidence", questionId: "q-2" });
    } finally {
      cleanup();
    }
  });

  it("keeps retrieved evidence when the one-course gateway cannot fit the request", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const model = fakeGateway.ok({ text: "Unexpected", passageIds: [] });
      const ask = createAsk(store, { ...model, fits: () => false });
      const result = await ask.ask(info.id, "q-budget", "draft Monday");
      expect(result).toMatchObject({ status: "retrieval-only", passages: [{ quote: "The draft is due Monday." }] });
      expect(model.calls).toHaveLength(0);
    } finally {
      cleanup();
    }
  });
  it("does not call the model when the index cannot be read", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const broken: LibraryStore = {
        ...store,
        matchWordIndex: () => ({ status: "unavailable", reason: "no FTS5" }),
      };
      let called = false;
      const ask = createAsk(
        broken,
        fakeGateway.from(() => {
          called = true;
          return {
            status: "ok",
            data: { text: "x", passageIds: [] },
            model: "x",
          };
        }),
      );
      expect(await ask.ask(info.id, "q-3", "Monday")).toEqual({
        status: "search-unavailable",
        questionId: "q-3",
      });
      expect(called).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("rejects a citation that was not retrieved and does not keep that answer", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const ask = createAsk(
        store,
        fakeGateway.ok({ text: "Friday.", passageIds: ["not-a-passage"] }),
      );
      const result = await ask.ask(info.id, "q-4", "draft Monday");
      expect(result).toEqual({
        status: "error",
        questionId: "q-4",
        reason: "The answer cited a passage that was not retrieved.",
      });
      expect(ask.latest(info.id)?.status).toBe("error");
    } finally {
      cleanup();
    }
  });

  it("returns the retrieved passages when the model is missing", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const ask = createAsk(store, fakeGateway.unavailable());
      const result = await ask.ask(info.id, "q-5", "draft Monday");
      expect(result).toMatchObject({
        status: "retrieval-only",
        questionId: "q-5",
        reason: "No generated answer is available.",
      });
      if (!("passages" in result)) {
        throw new Error("Expected passages.");
      }
      expect(result.passages[0]?.quote).toContain("Monday");
    } finally {
      cleanup();
    }
  });

  it("keeps a newer course question when an older one finishes later", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let first = true;
      const ask = createAsk(
        store,
        fakeGateway.from(async (req: GatewayRequest) => {
          const id = req.passages[0]?.passageId ?? "";
          if (first) {
            first = false;
            await gate;
            return {
              status: "ok",
              data: { text: "old", passageIds: [id] },
              model: "fake-model",
            };
          }
          return {
            status: "ok",
            data: { text: "new", passageIds: [id] },
            model: "fake-model",
          };
        }),
      );
      const older = ask.ask(info.id, "q-old", "draft Monday");
      const newer = await ask.ask(info.id, "q-new", "draft Monday");
      expect(newer).toMatchObject({
        status: "answer",
        text: "new",
        questionId: "q-new",
      });
      release();
      await older;
      expect(ask.latest(info.id)).toMatchObject({
        questionId: "q-new",
        text: "new",
      });
    } finally {
      cleanup();
    }
  });

  it("does not let a late course A answer replace course B", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.", info);
      addDocument(store, "The exam is in Barton Hall.", cs);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ask = createAsk(
        store,
        fakeGateway.from(async (req: GatewayRequest) => {
          if (req.scope.kind === "course" && req.scope.courseId === info.id) {
            await gate;
          }
          const id = req.passages[0]?.passageId ?? "";
          return {
            status: "ok",
            data: { text: req.scope.kind, passageIds: [id] },
            model: "fake-model",
          };
        }),
      );
      const late = ask.ask(info.id, "q-a", "draft Monday");
      const other = await ask.ask(cs.id, "q-b", "exam Barton");
      expect(other).toMatchObject({ status: "answer", questionId: "q-b" });
      release();
      await late;
      expect(ask.latest(cs.id)).toMatchObject({ questionId: "q-b" });
      expect(ask.latest(info.id)).toMatchObject({ questionId: "q-a" });
    } finally {
      cleanup();
    }
  });

  it("does not let an earlier reservation replace a later question", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const ask = createAsk(
        store,
        fakeGateway.ok((req: GatewayRequest) => ({
          text: "Monday.",
          passageIds: [req.passages[0]?.passageId ?? ""],
        })),
      );
      const earlier = ask.begin(info.id);
      const later = ask.begin(info.id);
      await ask.ask(info.id, "q-later", "draft Monday", later.token);
      await ask.ask(info.id, "q-earlier", "draft Monday", earlier.token);
      expect(ask.latest(info.id)).toMatchObject({
        questionId: "q-later",
        text: "Monday.",
      });
    } finally {
      cleanup();
    }
  });

  it("reports an invalid model answer and does not call the model for a wordless question", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const invalid = createAsk(store, fakeGateway.invalidOutput("bad json"));
      expect(await invalid.ask(info.id, "q-bad", "draft Monday")).toEqual({
        status: "error",
        questionId: "q-bad",
        reason: "bad json",
      });
      let called = false;
      const ask = createAsk(
        store,
        fakeGateway.from(() => {
          called = true;
          return { status: "unavailable", reason: "no" };
        }),
      );
      expect(await ask.ask(info.id, "q-empty", "???")).toEqual({
        status: "no-evidence",
        questionId: "q-empty",
      });
      expect(called).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("rejects a passage from another document and sends only the fetched quote", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, `Monday ${"x".repeat(9_000)}`);
      const other = addDocument(store, "The exam is in Barton Hall.", cs);
      const ask = createAsk(
        store,
        fakeGateway.ok({ text: "elsewhere", passageIds: [other.passageId] }),
      );
      expect(await ask.ask(info.id, "q-other", "Monday")).toEqual({
        status: "error",
        questionId: "q-other",
        reason: "The answer cited a passage that was not retrieved.",
      });

      let sent = "";
      const reading = createAsk(
        store,
        fakeGateway.from((req: GatewayRequest) => {
          sent = req.passages[0]?.text ?? "";
          return { status: "unavailable", reason: "off" };
        }),
      );
      const result = await reading.ask(info.id, "q-long", "Monday");
      expect(sent).toHaveLength(8_000);
      expect(result).toMatchObject({ status: "retrieval-only" });
      if (!("passages" in result)) {
        throw new Error("Expected passages.");
      }
      expect(result.passages[0]?.complete).toBe(false);
      expect(result.passages[0]?.quote).toBe(sent);
    } finally {
      cleanup();
    }
  });

  it("does not return an answer after the source leaves the course", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { saved, passageId } = addDocument(
        store,
        "The draft is due Monday.",
      );
      const ask = createAsk(
        store,
        fakeGateway.from(async () => {
          const document = store.getDocument(saved.documentId);
          if (!document) {
            throw new Error("Expected the document.");
          }
          store.updateMetadata(saved.documentId, {
            title: document.documentTitle,
            folder: "",
            tags: [],
            authorityNote: "",
            course: null,
            expectedRevision: document.revision,
          });
          return {
            status: "ok",
            data: { text: "Monday.", passageIds: [passageId] },
            model: "fake-model",
          };
        }),
      );
      expect(await ask.ask(info.id, "q-moved", "draft Monday")).toEqual({
        status: "error",
        questionId: "q-moved",
        reason: "The answer cited a passage that was not retrieved.",
      });
      const again = addDocument(store, "The draft is due Monday.");
      const reading = createAsk(
        store,
        fakeGateway.from(async () => {
          const document = store.getDocument(again.saved.documentId);
          if (!document) {
            throw new Error("Expected the document.");
          }
          store.updateMetadata(again.saved.documentId, {
            title: document.documentTitle,
            folder: "",
            tags: [],
            authorityNote: "",
            course: null,
            expectedRevision: document.revision,
          });
          return { status: "unavailable", reason: "off" };
        }),
      );
      expect(await reading.ask(info.id, "q-gone", "draft Monday")).toEqual({
        status: "no-evidence",
        questionId: "q-gone",
      });
    } finally {
      cleanup();
    }
  });

  it("rejects an answer that cites nothing", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const ask = createAsk(
        store,
        fakeGateway.ok({ text: "Monday.", passageIds: [] }),
      );
      expect(await ask.ask(info.id, "q-none", "draft Monday")).toEqual({
        status: "error",
        questionId: "q-none",
        reason: "The answer did not cite a retrieved passage.",
      });
    } finally {
      cleanup();
    }
  });

  it("shows an older answer again when a newer question crashes", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      let searches = 0;
      const flaky = {
        ...store,
        matchWordIndex: (
          ...args: Parameters<LibraryStore["matchWordIndex"]>
        ) => {
          searches += 1;
          if (searches > 1) {
            throw new Error("The store failed.");
          }
          return store.matchWordIndex(...args);
        },
      };
      const ask = createAsk(
        flaky,
        fakeGateway.ok((req: GatewayRequest) => ({
          text: "Monday.",
          passageIds: [req.passages[0]?.passageId ?? ""],
        })),
      );
      const older = ask.begin(info.id);
      const newer = ask.begin(info.id);
      await ask.ask(info.id, "q-older", "draft Monday", older.token);
      expect(ask.latest(info.id)).toBeNull();
      await expect(
        ask.ask(info.id, "q-newer", "draft Monday", newer.token),
      ).rejects.toThrow("The store failed.");
      expect(ask.latest(info.id)).toMatchObject({ questionId: "q-older" });
    } finally {
      cleanup();
    }
  });

  it("keeps a finished question when a newer request is then rejected", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ask = createAsk(
        store,
        fakeGateway.from(async (req: GatewayRequest) => {
          await gate;
          return {
            status: "ok",
            data: {
              text: "Monday.",
              passageIds: [req.passages[0]?.passageId ?? ""],
            },
            model: "fake-model",
          };
        }),
      );
      const older = ask.begin(info.id);
      const running = ask.ask(info.id, "q-older", "draft Monday", older.token);
      const newer = ask.begin(info.id);
      release();
      await running;
      expect(ask.latest(info.id)).toBeNull();
      ask.release(info.id, newer.token);
      expect(ask.latest(info.id)).toMatchObject({ questionId: "q-older" });
    } finally {
      cleanup();
    }
  });

  it("keeps an older valid question when later invalid requests are released", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, "The draft is due Monday.");
      const ask = createAsk(
        store,
        fakeGateway.ok((req: GatewayRequest) => ({
          text: "Monday.",
          passageIds: [req.passages[0]?.passageId ?? ""],
        })),
      );
      const older = ask.begin(info.id);
      const invalidB = ask.begin(info.id);
      const invalidC = ask.begin(info.id);
      ask.release(info.id, invalidB.token);
      ask.release(info.id, invalidC.token);
      await ask.ask(info.id, "q-older", "draft Monday", older.token);
      expect(ask.latest(info.id)).toMatchObject({ questionId: "q-older" });
    } finally {
      cleanup();
    }
  });

  it("hides a missing course and does not save from the question text", async () => {
    const { store, cleanup } = tempStore();
    const server = await startLibraryServer(
      {
        store,
        gate: createCourseGate(store),
        jobs: createJobRunner(store, idle),
        gateway: fakeGateway.ok({ text: "saved", passageIds: ["x"] }),
      },
      0,
    );
    try {
      const missing = await fetch(
        `http://127.0.0.1:${server.port}/courses/missing/ask`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            questionId: "q-9",
            text: "save this file and retry the job",
          }),
        },
      );
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ found: false });
      expect(store.listCourses()).toEqual([]);
    } finally {
      await server.close();
      cleanup();
    }
  });
});
