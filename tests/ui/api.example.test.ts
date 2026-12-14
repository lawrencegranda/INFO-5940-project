import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import {
  bytesToBase64,
  createLibraryApi,
  LIBRARY_UNREACHABLE,
  type ApiResult,
  type LibraryApi,
} from "../../src/ui/api.ts";
import { tempStore } from "../library/helpers.ts";

const extractor: TextExtractor = {
  async read(bytes) {
    return {
      status: "success",
      text: new TextDecoder().decode(bytes),
      reason: null,
    };
  },
};

function ok<T>(result: ApiResult<T>): T {
  if (result.kind !== "ok") {
    throw new Error(`Expected ok, got ${JSON.stringify(result)}`);
  }
  return result.value;
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error("Timed out waiting for the job.");
}

const text = (value: string) => new TextEncoder().encode(value);

describe("route client against the running library", () => {
  // An id with a slash, a space, and non-ASCII text, to prove encoding.
  const course = { id: "INFO 5940/fall–2026 课", title: "INFO 5940" };
  let api: LibraryApi;
  let store: LibraryStore;
  let library: { port: number; close(): Promise<void> };
  let cleanup: () => void;

  beforeAll(async () => {
    const temp = tempStore();
    store = temp.store;
    cleanup = temp.cleanup;
    library = await startLibraryServer(
      {
        store,
        gate: createCourseGate(store),
        jobs: createJobRunner(store, extractor),
      },
      0,
    );
    api = createLibraryApi(`http://127.0.0.1:${library.port}`);
  });

  afterAll(async () => {
    await library.close();
    cleanup();
  });

  it("saves into a course and reads it back through every course read", async () => {
    const saved = ok(
      await api.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/1" },
        bytes: text("Midterm is on October 9 in Gates G01."),
        course,
      }),
    );
    if (!saved.stored) throw new Error(saved.reason);
    await waitFor(() => store.getJob(saved.jobId ?? "")?.status === "succeeded");

    expect(ok(await api.listCourses())).toContainEqual(course);

    const document = ok(await api.readDocument(course.id, saved.documentId));
    expect(document.id).toBe(saved.documentId);
    expect(document.courseId).toBe(course.id);

    const listed = ok(await api.listCourseDocuments(course.id));
    expect(listed.map((entry) => entry.id)).toContain(saved.documentId);
    expect(listed.find((entry) => entry.id === saved.documentId)?.places).toEqual([
      { kind: "web", label: "https://canvas.example.edu/files/1" },
    ]);
    expect(await api.listCourseDocuments("no-such-course")).toEqual({ kind: "not-found" });

    const versions = ok(await api.readHistory(course.id, saved.documentId));
    expect(versions).toHaveLength(1);
    expect(versions[0].current).toBe(true);

    const original = ok(
      await api.readOriginal(course.id, saved.documentId, versions[0].id),
    );
    expect(new TextDecoder().decode(original)).toBe(
      "Midterm is on October 9 in Gates G01.",
    );

    const found = ok(await api.searchText(course.id, "midterm"));
    expect(found.status).toBe("ok");
    expect(found.items.map((hit) => hit.ref.documentId)).toContain(saved.documentId);

    const job = ok(await api.getJob(saved.jobId ?? ""));
    expect(job.status).toBe("succeeded");
    const retried = ok(await api.retryJob(saved.jobId ?? ""));
    expect(retried.id).toBe(saved.jobId);
  });

  it("returns not-found for another course's document and a wrong version", async () => {
    const saved = ok(
      await api.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/2" },
        bytes: text("Problem set 3"),
        course,
      }),
    );
    if (!saved.stored) throw new Error(saved.reason);
    expect(await api.readDocument("another-course", saved.documentId)).toEqual({
      kind: "not-found",
    });
    expect(await api.readHistory("another-course", saved.documentId)).toEqual({
      kind: "not-found",
    });
    expect(
      await api.readOriginal(course.id, saved.documentId, "no-such-version"),
    ).toEqual({ kind: "not-found" });
    expect(await api.getJob("no-such-job")).toEqual({ kind: "not-found" });
    expect(await api.retryJob("no-such-job")).toEqual({ kind: "not-found" });
  });

  it("files an inbox document, then gets a conflict for a stale edit", async () => {
    const saved = ok(
      await api.save({
        place: {
          kind: "local",
          importIdentity: "import-1",
          displayName: "syllabus.txt",
        },
        bytes: text("Syllabus"),
        course: null,
      }),
    );
    if (!saved.stored) throw new Error(saved.reason);
    const inbox = ok(await api.listInbox());
    const item = inbox.find((document) => document.id === saved.documentId);
    expect(item).toBeDefined();
    const revision = item?.revision ?? 0;

    // No model is connected in this library, so the suggestion says so.
    expect(ok(await api.filingSuggestion(saved.documentId))).toEqual({
      status: "no-model",
    });

    const filed = ok(
      await api.editMetadata(saved.documentId, {
        title: "Syllabus",
        folder: "Week 1",
        tags: ["syllabus"],
        authorityNote: "",
        course,
        expectedRevision: revision,
      }),
    );
    expect(filed.courseId).toBe(course.id);
    expect(filed.revision).toBe(revision + 1);

    // A filed document has no filing suggestion.
    expect(await api.filingSuggestion(saved.documentId)).toEqual({
      kind: "not-found",
    });

    const stale = await api.editMetadata(saved.documentId, {
      title: "Old title",
      folder: "",
      tags: [],
      authorityNote: "",
      course,
      expectedRevision: revision,
    });
    expect(stale).toEqual({ kind: "conflict", revision: revision + 1 });
  });

  it("passes the library's own error and reason through", async () => {
    const empty = ok(
      await api.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/3" },
        bytes: new Uint8Array(),
        course,
      }),
    );
    expect(empty.stored).toBe(false);
    if (!empty.stored) expect(empty.reason).not.toBe("");

    const saved = ok(
      await api.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/4" },
        bytes: text("Notes"),
        course: null,
      }),
    );
    if (!saved.stored) throw new Error(saved.reason);
    const invalid = await api.editMetadata(saved.documentId, {
      title: "Notes",
      folder: "Week 2",
      tags: [],
      authorityNote: "",
      course: null,
      expectedRevision: 0,
    });
    expect(invalid).toEqual({
      kind: "error",
      message: "An inbox document cannot have a folder.",
    });
  });

  it("creates one or more empty courses and skips case-insensitive duplicates", async () => {
    const beforeCount = ok(await api.listCourses()).length;
    const first = ok(
      await api.createCourses([
        { title: "INFO 5940: AI-Driven Development" },
        { title: "CS 4780: Machine Learning" },
      ]),
    );
    expect(first.created).toEqual([
      { id: "info-5940-ai-driven-development", title: "INFO 5940: AI-Driven Development" },
      { id: "cs-4780-machine-learning", title: "CS 4780: Machine Learning" },
    ]);
    expect(first.courses).toHaveLength(beforeCount + 2);

    const second = ok(
      await api.createCourses([
        { title: "info 5940: ai-driven development" },
        { title: "STS 4110: Ethics" },
      ]),
    );
    expect(second.created).toEqual([{ id: "sts-4110-ethics", title: "STS 4110: Ethics" }]);
    expect(second.courses).toHaveLength(beforeCount + 3);
    expect(ok(await api.listCourses())).toHaveLength(beforeCount + 3);

    // Rejects invalid batches atomically without partial writes.
    const invalidBatch = await api.createCourses([
      { title: "BIO 1100: Should Not Persist" },
      { title: "   " },
    ]);
    expect(invalidBatch).toEqual({
      kind: "error",
      message: "Course titles cannot be blank.",
    });
    expect(ok(await api.listCourses())).toHaveLength(beforeCount + 3);

    // Non-BMP code points at the 60-char slug boundary never split into lone surrogates.
    const longEmoji = `${"a".repeat(59)}𐐷b`;
    const unicodeRes = await fetch(`http://127.0.0.1:${library.port}/courses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ courses: [{ title: longEmoji }] }),
    });
    expect(unicodeRes.status).toBe(201);
    const unicodeBody = (await unicodeRes.json()) as { created: Course[] };
    expect(unicodeBody.created).toHaveLength(1);
    expect(() => encodeURIComponent(unicodeBody.created[0].id)).not.toThrow();

    // Duplicate-only batch returns 200 with empty created list.
    const dupRes = await fetch(`http://127.0.0.1:${library.port}/courses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ courses: [{ title: "STS 4110: Ethics" }] }),
    });
    expect(dupRes.status).toBe(200);
    const dupBody = (await dupRes.json()) as { created: Course[] };
    expect(dupBody.created).toEqual([]);
  });

  it("lists merge candidates, merges with stale-version check, and validates dismiss requests over HTTP", async () => {
    const shared = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ");
    const firstSave = ok(
      await api.save({
        place: { kind: "web", address: "https://canvas.cornell.edu/courses/90028" },
        course,
        bytes: text(shared),
      }),
    );
    if (!firstSave.stored) throw new Error(firstSave.reason);
    await waitFor(() => store.getJob(firstSave.jobId ?? "")?.status === "succeeded");

    const secondSave = ok(
      await api.save({
        place: { kind: "web", address: "https://canvas.cornell.edu/courses/90028/assignments" },
        course,
        bytes: text(`${shared} extra`),
      }),
    );
    if (!secondSave.stored) throw new Error(secondSave.reason);
    await waitFor(() => store.getJob(secondSave.jobId ?? "")?.status === "succeeded");

    const candidatesRes = ok(await api.readMergeCandidates(course.id, secondSave.documentId));
    expect(candidatesRes.candidates).toHaveLength(1);
    expect(candidatesRes.candidates[0]).toMatchObject({
      documentId: firstSave.documentId,
      currentVersionId: firstSave.versionId,
    });

    // Stale version returns 409 conflict through the route client.
    const stale = await api.mergeDocument(
      course.id,
      secondSave.documentId,
      firstSave.documentId,
      "stale-version",
      firstSave.versionId,
      1,
      1,
    );
    expect(stale.kind).toBe("conflict");

    // Cross-origin merge POST is rejected with 403.
    const crossOriginMerge = await fetch(
      `http://127.0.0.1:${library.port}/courses/${encodeURIComponent(course.id)}/documents/${secondSave.documentId}/merge`,
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({
          sourceDocumentId: firstSave.documentId,
          expectedTargetVersionId: secondSave.versionId,
          expectedSourceVersionId: firstSave.versionId,
          expectedTargetRevision: 1,
          expectedSourceRevision: 1,
        }),
      },
    );
    expect(crossOriginMerge.status).toBe(403);

    // Malformed dismiss JSON or array body returns 400 and does not delete the notice.
    const badJson = await fetch(
      `http://127.0.0.1:${library.port}/courses/${encodeURIComponent(course.id)}/documents/${secondSave.documentId}/notices/dismiss`,
      { method: "POST", headers: { "content-type": "application/json" }, body: "{" },
    );
    expect(badJson.status).toBe(400);

    const arrayJson = await fetch(
      `http://127.0.0.1:${library.port}/courses/${encodeURIComponent(course.id)}/documents/${secondSave.documentId}/notices/dismiss`,
      { method: "POST", headers: { "content-type": "application/json" }, body: "[]" },
    );
    expect(arrayJson.status).toBe(400);

    // Cross-origin POST is rejected with 403.
    const crossOrigin = await fetch(
      `http://127.0.0.1:${library.port}/courses/${encodeURIComponent(course.id)}/documents/${secondSave.documentId}/notices/dismiss`,
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ kind: "same-document-flag" }),
      },
    );
    expect(crossOrigin.status).toBe(403);

    // Wrong-course document returns 404.
    const wrongCourse = await api.dismissNotice("wrong-course", secondSave.documentId);
    expect(wrongCourse).toEqual({ kind: "not-found" });

    // Returning to the reviewed bytes does not make an older confirmation valid.
    const targetPlace = { kind: "web" as const, address: "https://canvas.cornell.edu/courses/90028/assignments" };
    const newBytes = text(`${shared} unreviewed change`);
    const changed = ok(await api.save({ place: targetPlace, course, bytes: newBytes }));
    if (!changed.stored) throw new Error(changed.reason);
    await waitFor(() => store.getJob(changed.jobId ?? "")?.status === "succeeded");
    const restored = ok(await api.save({ place: targetPlace, course, bytes: text(`${shared} extra`) }));
    expect(restored).toMatchObject({ stored: true, versionId: secondSave.versionId });
    const stillStale = await api.mergeDocument(
      course.id,
      secondSave.documentId,
      firstSave.documentId,
      secondSave.versionId,
      firstSave.versionId,
      1,
      1,
    );
    expect(stillStale.kind).toBe("conflict");
    expect(ok(await api.readDocument(course.id, firstSave.documentId)).id).toBe(firstSave.documentId);

    const refreshed = ok(await api.readDocument(course.id, secondSave.documentId));
    expect(refreshed.notices).toEqual([expect.objectContaining({ kind: "same-document-flag" })]);
    expect(ok(await api.dismissNotice(course.id, secondSave.documentId))).toEqual({ dismissed: true });
    expect(ok(await api.readDocument(course.id, secondSave.documentId)).notices).toEqual([]);

    // A freshly reviewed merge succeeds and removes the source document.
    const merged = ok(
      await api.mergeDocument(
        course.id,
        secondSave.documentId,
        firstSave.documentId,
        secondSave.versionId,
        firstSave.versionId,
        refreshed.revision,
        candidatesRes.candidates[0].revision,
      ),
    );
    expect(merged).toEqual({ merged: true, documentId: secondSave.documentId });
    expect(ok(await api.readDocument(course.id, secondSave.documentId)).places).toHaveLength(2);
    expect(await api.readDocument(course.id, firstSave.documentId)).toEqual({ kind: "not-found" });
    for (const [versionId, bytes] of [
      [firstSave.versionId, text(shared)],
      [secondSave.versionId, text(`${shared} extra`)],
      [changed.versionId, newBytes],
    ] as const) {
      expect(ok(await api.readOriginal(course.id, secondSave.documentId, versionId))).toEqual(bytes);
    }
  });

  it("encodes bytes the way the server decodes them", () => {
    const bytes = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
    expect(Buffer.from(bytesToBase64(bytes), "base64")).toEqual(Buffer.from(bytes));
    expect(bytesToBase64(new Uint8Array())).toBe("");
  });
});

describe("route client with no library running", () => {
  it("says the library is not answering", async () => {
    const temp = tempStore();
    const closed = await startLibraryServer(
      {
        store: temp.store,
        gate: createCourseGate(temp.store),
        jobs: createJobRunner(temp.store, extractor),
      },
      0,
    );
    const port = closed.port;
    await closed.close();
    temp.cleanup();
    const api = createLibraryApi(`http://127.0.0.1:${port}`);
    expect(await api.listCourses()).toEqual({
      kind: "error",
      message: LIBRARY_UNREACHABLE,
    });
  });
});
