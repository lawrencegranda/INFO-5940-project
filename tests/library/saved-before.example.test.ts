import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { fetchSavedBefore } from "../../src/extension/library.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { tempStore } from "./helpers.ts";

// Follow-up plan Step 3: `copy` on a stored save, and the read-only lookup
// GET /places?address=<cleaned address>.

const info: Course = { id: "info-5940", title: "INFO 5940" };
const idle: TextExtractor = { read: async () => ({ status: "success", text: "", reason: null }) };
const address = "https://canvas.example.edu/courses/1/pages/week-3";
const web = { kind: "web" as const, address };

describe("copy on a stored save", () => {
  it("is new, then same-copy for the same bytes, then new-copy for changed bytes", () => {
    const { store, cleanup } = tempStore();
    try {
      const save = (text: string, day: string) =>
        store.save({ place: web, bytes: Buffer.from(text), course: info, failureReason: null, day });
      expect(save("week 3", "2026-12-12")).toMatchObject({ stored: true, copy: "new" });
      expect(save("week 3", "2026-12-13")).toMatchObject({ stored: true, copy: "same-copy", jobId: null, lastConfirmed: "2026-12-13" });
      expect(save("week 3, changed", "2026-12-13")).toMatchObject({ stored: true, copy: "new-copy" });
      // The same bytes from another place join the same document: nothing changed.
      const elsewhere = store.save({ place: { kind: "web", address: `${address}/copy` }, bytes: Buffer.from("week 3"), course: null, failureReason: null, day: "2026-12-13" });
      expect(elsewhere).toMatchObject({ stored: true, copy: "same-copy" });
      // An empty save stores nothing and has no copy.
      expect(store.save({ place: web, bytes: new Uint8Array(), course: null, failureReason: null, day: "2026-12-13" })).toEqual({
        stored: false,
        reason: "No bytes arrived.",
      });
    } finally {
      cleanup();
    }
  });
});

describe("GET /places", () => {
  it("answers the document, its course, last save day and copies for a saved address, else 404", async () => {
    const { store, cleanup } = tempStore();
    const server = await startLibraryServer(
      { store, gate: createCourseGate(store), jobs: createJobRunner(store, idle) },
      0,
    );
    const base = `http://127.0.0.1:${server.port}`;
    const lookup = (value: string) => fetch(`${base}/places?address=${encodeURIComponent(value)}`);
    try {
      expect((await lookup(address)).status).toBe(404);
      const first = store.save({ place: web, bytes: Buffer.from("one"), course: info, failureReason: null, day: "2026-12-12" });
      store.save({ place: web, bytes: Buffer.from("two"), course: info, failureReason: null, day: "2026-12-13" });
      if (!first.stored) throw new Error("Expected a save.");
      const found = await lookup(address);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({
        documentId: first.documentId,
        courseId: info.id,
        lastConfirmed: "2026-12-13",
        copies: 2,
      });
      // Exact cleaned address only: another path or a query is another place.
      expect((await lookup(`${address}?module_item_id=4`)).status).toBe(404);
      expect((await fetch(`${base}/places`)).status).toBe(400);

      // The popup's lookup, pointed at this library.
      const send = ((url: string, init: RequestInit) => fetch(url.replace(":4310", `:${server.port}`), init)) as typeof fetch;
      expect(await fetchSavedBefore(address, send)).toEqual({
        documentId: first.documentId,
        courseId: info.id,
        lastConfirmed: "2026-12-13",
        copies: 2,
      });
      expect(await fetchSavedBefore(`${address}/other`, send)).toBeNull();

      store.removeDocument(first.documentId);
      expect((await lookup(address)).status).toBe(404);
    } finally {
      await server.close();
      cleanup();
    }
  });

  it("is quiet when the library is off or answers something else", async () => {
    const offline = (() => Promise.reject(new TypeError("offline"))) as unknown as typeof fetch;
    expect(await fetchSavedBefore(address, offline)).toBeNull();
    const odd = (async () => Response.json({ hello: "world" })) as unknown as typeof fetch;
    expect(await fetchSavedBefore(address, odd)).toBeNull();
  });
});
