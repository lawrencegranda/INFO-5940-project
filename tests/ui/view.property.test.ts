// Property tests for the page's pure parts (plan Step 4). PBT-02 round trips
// and PBT-03 invariants. Seed from FAST_CHECK_SEED, like the library tests.
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { bytesToBase64, createLibraryApi, paths, type LibraryApi } from "../../src/ui/api.ts";
import {
  formatTags,
  jobView,
  newCourseId,
  originalView,
  parseTags,
  plainReason,
} from "../../src/ui/view.ts";
import { tempStore } from "../library/helpers.ts";
import {
  courseId,
  documentId,
  fileBytes,
  jobRecord,
  routeId,
  storableCourseId,
  tagList,
} from "./generators.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261205);
console.log(`fast-check seed ${seed}`);

// The route patterns as `src/library/server.ts` writes them. The live-server
// property below checks the same thing against the real routes.
const SERVER = {
  document: /^\/courses\/([^/]+)\/documents\/([^/]+)$/,
  history: /^\/courses\/([^/]+)\/documents\/([^/]+)\/history$/,
  original: /^\/courses\/([^/]+)\/documents\/([^/]+)\/original$/,
  metadata: /^\/documents\/([^/]+)\/metadata$/,
  filing: /^\/documents\/([^/]+)\/filing-suggestion$/,
  hits: /^\/courses\/([^/]+)\/hits$/,
  job: /^\/jobs\/([^/]+)$/,
  retry: /^\/jobs\/([^/]+)\/retry$/,
};

// What the server does with a request path before matching.
function serverSees(path: string, pattern: RegExp) {
  const url = new URL(path, "http://127.0.0.1");
  const match = url.pathname.match(pattern);
  return {
    ids: match ? match.slice(1).map((part) => decodeURIComponent(part)) : null,
    query: url.searchParams,
  };
}

describe("route paths round-trip (PBT-02)", () => {
  it("gives the server back the same course and document ids", () => {
    fc.assert(
      fc.property(courseId, documentId, routeId, (course, document, version) => {
        expect(serverSees(paths.document(course, document), SERVER.document).ids).toEqual([
          course,
          document,
        ]);
        expect(serverSees(paths.history(course, document), SERVER.history).ids).toEqual([
          course,
          document,
        ]);
        const original = serverSees(
          paths.original(course, document, version),
          SERVER.original,
        );
        expect(original.ids).toEqual([course, document]);
        expect(original.query.get("version")).toBe(version);
      }),
      { seed, numRuns: 200 },
    );
  });

  it("gives the server back the same document, job, and search text", () => {
    fc.assert(
      fc.property(documentId, routeId, fc.string({ unit: "binary" }), (document, job, query) => {
        expect(serverSees(paths.metadata(document), SERVER.metadata).ids).toEqual([document]);
        expect(serverSees(paths.filingSuggestion(document), SERVER.filing).ids).toEqual([
          document,
        ]);
        expect(serverSees(paths.job(job), SERVER.job).ids).toEqual([job]);
        expect(serverSees(paths.retry(job), SERVER.retry).ids).toEqual([job]);
        const search = serverSees(paths.hits(document, query, 50), SERVER.hits);
        expect(search.ids).toEqual([document]);
        expect(search.query.get("q") ?? "").toBe(query);
        expect(search.query.get("limit")).toBe("50");
      }),
      { seed, numRuns: 200 },
    );
  });

  it("documents the two ids no route can carry", () => {
    // A URL reads "." and ".." as folder steps, even percent-encoded, so they
    // never reach the route. The generators leave them out for that reason.
    for (const id of [".", ".."]) {
      expect(serverSees(paths.document(id, "doc"), SERVER.document).ids).not.toEqual([
        id,
        "doc",
      ]);
    }
  });
});

describe("route ids round-trip through the running library (PBT-02)", () => {
  const extractor: TextExtractor = {
    async read() {
      return { status: "failed", text: "", reason: "not read in this test" };
    },
  };
  let api: LibraryApi;
  let library: { port: number; close(): Promise<void> };
  let cleanup: () => void;

  beforeAll(async () => {
    const temp = tempStore();
    cleanup = temp.cleanup;
    library = await startLibraryServer(
      {
        store: temp.store,
        gate: createCourseGate(temp.store),
        jobs: createJobRunner(temp.store, extractor),
      },
      0,
    );
    api = createLibraryApi(`http://127.0.0.1:${library.port}`);
  });

  afterAll(async () => {
    await library.close();
    cleanup();
  });

  it("finds a saved document in its course by any course id, and only there", async () => {
    await fc.assert(
      fc.asyncProperty(storableCourseId, fileBytes, async (course, bytes) => {
        // Unique bytes each run. The library treats the same bytes as the same
        // document and keeps it in the course it was first filed in, so a
        // repeat of earlier bytes would be found in that earlier course.
        const unique = new TextEncoder().encode(`${crypto.randomUUID()}\n`);
        const saved = await api.save({
          place: { kind: "web", address: `https://canvas.example.edu/${crypto.randomUUID()}` },
          bytes: new Uint8Array([...unique, ...bytes]),
          course: { id: course, title: "Course" },
        });
        if (saved.kind !== "ok") throw new Error(JSON.stringify(saved));
        if (!saved.value.stored) return; // an empty file stores nothing
        const read = await api.readDocument(course, saved.value.documentId);
        expect(read.kind).toBe("ok");
        if (read.kind === "ok") expect(read.value.courseId).toBe(course);
        const elsewhere = await api.readDocument(`${course}-other`, saved.value.documentId);
        expect(elsewhere).toEqual({ kind: "not-found" });
      }),
      { seed, numRuns: 40 },
    );
  });
});

describe("save bytes round-trip (PBT-02)", () => {
  it("decodes on the server to the same bytes and passes its base64 check", () => {
    fc.assert(
      fc.property(fileBytes, (bytes) => {
        const encoded = bytesToBase64(bytes);
        // The check `decodeBytes` in server.ts applies.
        expect(/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) && encoded.length % 4 === 0).toBe(true);
        expect(new Uint8Array(Buffer.from(encoded, "base64"))).toEqual(bytes);
      }),
      { seed, numRuns: 200 },
    );
  });
});

describe("tag text (PBT-02)", () => {
  it("formats and parses back to the same tags", () => {
    fc.assert(
      fc.property(tagList, (tags) => {
        expect(parseTags(formatTags(tags))).toEqual(tags);
      }),
      { seed, numRuns: 200 },
    );
  });

  it("is stable after one parse of any typed text", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 80 }), (typed) => {
        const once = parseTags(typed);
        expect(parseTags(formatTags(once))).toEqual(once);
      }),
      { seed, numRuns: 200 },
    );
  });
});

describe("display invariants (PBT-03)", () => {
  it("never labels a job done unless it succeeded", () => {
    fc.assert(
      fc.property(jobRecord, (job) => {
        const view = jobView(job);
        const done =
          view.tone === "done" || view.label === "Done" || view.label === "Ready to search";
        expect(done).toBe(job.status === "succeeded");
        if (job.status === "failed" || job.status === "unsupported") {
          expect(view.canRetry).toBe(true);
          expect(view.reason).not.toBeNull();
        }
      }),
      { seed, numRuns: 300 },
    );
  });

  it("detects every file as one of four kinds without throwing", () => {
    fc.assert(
      fc.property(fileBytes, (bytes) => {
        const view = originalView(bytes);
        expect(["pdf", "html", "text", "download"]).toContain(view.kind);
      }),
      { seed, numRuns: 300 },
    );
  });
});

describe("new course ids (PBT-03)", () => {
  it("are never empty, a dot segment, taken, or holding a control character", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "binary", maxLength: 40 }),
        fc.array(fc.string({ maxLength: 12 }), { maxLength: 6 }),
        (title, taken) => {
          const id = newCourseId(title, taken);
          expect(id).not.toBe("");
          expect(id === "." || id === "..").toBe(false);
          expect(taken).not.toContain(id);
          expect(/\p{Cc}/u.test(id)).toBe(false);
          // It travels through a route path and back unchanged.
          expect(decodeURIComponent(encodeURIComponent(id))).toBe(id);
        },
      ),
      { seed, numRuns: 300 },
    );
  });
});

// Step 12b (PBT-03): the plain reason keeps the library's count and every
// listed address, for any count.
describe("plain reasons", () => {
  it("keeps the count for any number of files (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 100000 }), fc.array(fc.webUrl(), { minLength: 1, maxLength: 3 }), (count, urls) => {
        const shown = plainReason(`${count} embedded files were not read: ${urls.join(", ")}.`);
        return shown.text === `${count} images or files inside this page weren't read.` && shown.details.length === urls.length;
      }),
      { seed, numRuns: 200 },
    );
  });
});
