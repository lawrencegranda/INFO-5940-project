import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

// Plan Step 7a: GET /courses/:courseId/hits and POST /courses/:courseId/passages
// return SearchResult and FetchResult unchanged.

const info: Course = { id: "info-5940", title: "INFO 5940" };
const cs: Course = { id: "cs-4780", title: "CS 4780" };
const idle: TextExtractor = { read: async () => ({ status: "success", text: "", reason: null }) };

function addDocument(store: LibraryStore, course: Course, text: string, n: number) {
  const saved = store.save({
    place: { kind: "web", address: `https://canvas.example.edu/routes-${n}` },
    bytes: Buffer.from(`file ${n}`),
    course,
    failureReason: null,
    day: "2026-12-08",
  });
  if (!saved.stored) throw new Error("Expected the original to be stored.");
  store.recordExtraction(
    saved.versionId,
    { status: "success", text, passages: [{ text, location: { kind: "page", page: 1 } }], reason: null },
    "2026-12-08",
  );
  store.refreshWordIndex(saved.documentId);
  return saved;
}

async function withServer(store: LibraryStore, run: (base: string) => Promise<void>) {
  const server = await startLibraryServer(
    { store, gate: createCourseGate(store), jobs: createJobRunner(store, idle) },
    0,
  );
  try {
    await run(`http://127.0.0.1:${server.port}`);
  } finally {
    await server.close();
  }
}

describe("search routes (Step 7a)", () => {
  it("returns the same partial-match evidence through /hits and Ask without a model", async () => {
    const { store, cleanup } = tempStore();
    try {
      const text = "Assignment 2 is due December 16";
      const query = "When is Assignment 2 due?";
      const saved = addDocument(store, info, text, 1);
      await withServer(store, async (base) => {
        const course = `${base}/courses/${info.id}`;
        const hits = await fetch(`${course}/hits?q=${encodeURIComponent(query)}`);
        expect(hits.status).toBe(200);
        const found = await hits.json();
        expect(found).toMatchObject({
          status: "ok", mode: "keyword",
          items: [{ ref: { documentId: saved.documentId }, preview: text }],
        });
        const ask = await fetch(`${course}/ask`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ questionId: "due", text: query }),
        });
        expect(ask.status).toBe(200);
        expect(await ask.json()).toMatchObject({
          status: "retrieval-only", questionId: "due",
          passages: [{ ref: found.items[0].ref, quote: text }],
        });
      });
    } finally {
      cleanup();
    }
  });

  it("returns hits for a match, ok with no items for no match, and fetches the hit", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, info, "The final exam is in Barton Hall.", 1);
      await withServer(store, async (base) => {
        const found = await (await fetch(`${base}/courses/info-5940/hits?q=Barton&limit=5`)).json();
        expect(found.status).toBe("ok");
        expect(found.mode).toBe("keyword");
        expect(found.items).toHaveLength(1);
        expect(Object.keys(found).sort()).toEqual(["items", "mode", "status"]);

        const none = await (await fetch(`${base}/courses/info-5940/hits?q=Statler`)).json();
        expect(none).toEqual({ status: "ok", mode: "keyword", items: [] });

        const fetched = await fetch(`${base}/courses/info-5940/passages`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refs: [found.items[0].ref] }),
        });
        const body = await fetched.json();
        expect(body.missing).toEqual([]);
        expect(body.items[0].quote).toBe("The final exam is in Barton Hall.");
      });
    } finally {
      cleanup();
    }
  });

  it("does not return another course's passages", async () => {
    const { store, cleanup } = tempStore();
    try {
      addDocument(store, cs, "Problem set 9 is due Friday.", 2);
      await withServer(store, async (base) => {
        const other = await (await fetch(`${base}/courses/cs-4780/hits?q=Friday`)).json();
        const ref = other.items[0].ref;
        expect((await (await fetch(`${base}/courses/info-5940/hits?q=Friday`)).json()).items).toEqual([]);
        const body = await (
          await fetch(`${base}/courses/info-5940/passages`, {
            method: "POST",
            body: JSON.stringify({ refs: [ref] }),
          })
        ).json();
        expect(body).toEqual({ items: [], missing: [ref] });
        const bad = await fetch(`${base}/courses/info-5940/passages`, { method: "POST", body: "{}" });
        expect(bad.status).toBe(400);
      });
    } finally {
      cleanup();
    }
  });

  it("reports index_unavailable when the index cannot be read", async () => {
    const { store, cleanup } = tempStore();
    try {
      const broken: LibraryStore = {
        ...store,
        matchWordIndex: () => ({ status: "unavailable", reason: "no FTS5" }),
      };
      await withServer(broken, async (base) => {
        expect(await (await fetch(`${base}/courses/info-5940/hits?q=exam`)).json()).toEqual({
          status: "index_unavailable",
          mode: "keyword",
          items: [],
        });
      });
    } finally {
      cleanup();
    }
  });
});
