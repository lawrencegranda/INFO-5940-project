import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { fetchSavedBefore } from "../../src/extension/library.ts";
import { outcomeOf } from "../../src/extension/transfer.ts";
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
  it("distinguishes unchanged saves from new aliases, restored older versions, and newly filed inbox saves", () => {
    const { store, cleanup } = tempStore();
    try {
      const save = (text: string, day: string) =>
        store.save({ place: web, bytes: Buffer.from(text), course: info, failureReason: null, day });
      const first = save("week 3", "2026-12-12");
      expect(first).toMatchObject({ stored: true, copy: "new" });
      if (!first.stored) throw new Error("expected first");

      const unchanged = save("week 3", "2026-12-13");
      expect(unchanged).toMatchObject({ stored: true, copy: "same-copy", jobId: null, lastConfirmed: "2026-12-13" });
      expect(outcomeOf(unchanged)).toBe("Already saved, nothing changed");

      const updated = save("week 3, changed", "2026-12-13");
      expect(updated).toMatchObject({ stored: true, copy: "new-copy" });
      expect(outcomeOf(updated)).toBe("Saved a new copy");

      // Re-saving an older version at the same place makes it current again (library changed, still byte-deduplicated).
      const restoredOlder = save("week 3", "2026-12-13");
      expect(restoredOlder).toMatchObject({
        stored: true,
        documentId: first.documentId,
        versionId: first.versionId,
        jobId: null,
        copy: "new-copy",
      });
      expect(outcomeOf(restoredOlder)).toBe("Saved a new copy");
      expect(save("week 3", "2026-12-13")).toMatchObject({ stored: true, copy: "same-copy" });

      // The same bytes at a new alias reuse the same document/version while reporting a new place save.
      const elsewhere = store.save({
        place: { kind: "web", address: `${address}/copy` },
        bytes: Buffer.from("week 3"),
        course: null,
        failureReason: null,
        day: "2026-12-13",
      });
      expect(elsewhere).toMatchObject({
        stored: true,
        documentId: first.documentId,
        versionId: first.versionId,
        jobId: null,
        copy: "new",
      });
      expect(outcomeOf(elsewhere)).toBe("Saved");
      expect(
        store.save({
          place: { kind: "web", address: `${address}/copy` },
          bytes: Buffer.from("week 3"),
          course: null,
          failureReason: null,
          day: "2026-12-13",
        }),
      ).toMatchObject({ stored: true, copy: "same-copy" });

      // Filing an inbox document on a same-bytes re-save reports a change until re-saved with no further change.
      const inboxPlace = { kind: "web" as const, address: `${address}/inbox` };
      const unfiled = store.save({ place: inboxPlace, bytes: Buffer.from("inbox item"), course: null, failureReason: null, day: "2026-12-13" });
      expect(unfiled).toMatchObject({ stored: true, copy: "new" });
      if (!unfiled.stored) throw new Error("expected unfiled");
      const filedNow = store.save({ place: inboxPlace, bytes: Buffer.from("inbox item"), course: info, failureReason: null, day: "2026-12-13" });
      expect(filedNow).toMatchObject({ stored: true, documentId: unfiled.documentId, copy: "new-copy" });
      expect(outcomeOf(filedNow)).toBe("Saved a new copy");
      expect(store.save({ place: inboxPlace, bytes: Buffer.from("inbox item"), course: info, failureReason: null, day: "2026-12-13" })).toMatchObject({
        stored: true,
        copy: "same-copy",
      });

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

  it("tracks lastConfirmed per web place when identical bytes are saved at two addresses on different days", () => {
    const { store, cleanup } = tempStore();
    try {
      const a = `${address}/a`;
      const b = `${address}/b`;
      const shared = Buffer.from("shared bytes");
      store.save({ place: { kind: "web", address: a }, bytes: shared, course: info, failureReason: null, day: "2026-12-01" });
      store.save({ place: { kind: "web", address: b }, bytes: shared, course: info, failureReason: null, day: "2026-12-13" });
      expect(store.findWebPlace(a)?.lastConfirmed).toBe("2026-12-01");
      expect(store.findWebPlace(b)?.lastConfirmed).toBe("2026-12-13");
    } finally {
      cleanup();
    }
  });
});
