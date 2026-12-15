// Route client for the library page (plan Step 2). One function per library
// route. The page only talks to the library through these functions; it never
// opens the database or reads `data/`.
//
// Types come from the library itself with `import type`, so they are erased
// from the page bundle and cannot drift from what the routes send.
import type {
  Course,
  DocumentMetadata,
  SaveResult,
  SourcePlace,
} from "../library/domain.ts";
import type { CourseConflicts } from "../library/knowledge/conflicts.ts";
import type { FilingResult } from "../library/knowledge/filing.ts";
import type { AskResult } from "../library/ask.ts";
import type { HarnessResult } from "../library/ask-harness.ts";
import type {
  EvidenceRef,
  FetchedPassage,
  FetchResult,
  SearchHit,
  SearchResult,
} from "../library/query/contracts.ts";
import type {
  DocumentJob,
  DocumentPlace,
  LibraryJob,
  MergeCandidate,
  StoredDocument,
  StoredFact,
  StoredVersion,
} from "../library/store.ts";
export type { MergeCandidate };

export type {
  AskResult,
  HarnessResult,
  Course,
  CourseConflicts,
  EvidenceRef,
  FetchedPassage,
  FetchResult,
  DocumentJob,
  DocumentPlace,
  FilingResult,
  LibraryJob,
  SaveResult,
  SearchHit,
  SearchResult,
  StoredDocument,
  StoredFact,
  StoredVersion,
};

// Every call ends in one of these. `not-found` is how the library says a
// document is not in this course (or does not exist); the screens show
// "Not in this course" and nothing else. `conflict` only comes from a
// metadata edit whose revision is stale.
export type ApiResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "not-found" }
  | {
      kind: "conflict";
      revision: number;
      copies?: number;
      documentRevision?: number;
      currentVersionId?: string | null;
    }
  | { kind: "error"; message: string };

export type SaveRequest = {
  place: SourcePlace;
  bytes: Uint8Array;
  course: Course | null;
};

export type MetadataSaved = {
  documentId: string;
  revision: number;
  courseId: string | null;
  title: string;
  folder: string;
  tags: string[];
  authorityNote: string;
};

// The most hits the library returns for one search (its SEARCH_MAX_LIMIT).
export const SEARCH_LIMIT = 50;

export const LIBRARY_UNREACHABLE =
  "The library is not answering at 127.0.0.1:4310. Start it with `npm start`, then try again.";

// Route paths. Every id is percent-encoded, so an id with a slash, space, or
// non-ASCII text stays one path segment and the server decodes it back.
export const paths = {
  saves: () => "/saves",
  metadata: (documentId: string) => `/documents/${seg(documentId)}/metadata`,
  remove: (documentId: string) => `/documents/${seg(documentId)}/remove`,
  filingSuggestion: (documentId: string) =>
    `/documents/${seg(documentId)}/filing-suggestion`,
  inbox: () => "/inbox",
  courses: () => "/courses",
  courseDocuments: (courseId: string) => `/courses/${seg(courseId)}/documents`,
  document: (courseId: string, documentId: string) =>
    `/courses/${seg(courseId)}/documents/${seg(documentId)}`,
  history: (courseId: string, documentId: string) =>
    `${paths.document(courseId, documentId)}/history`,
  mergeCandidates: (courseId: string, documentId: string) =>
    `${paths.document(courseId, documentId)}/merge-candidates`,
  mergeDocument: (courseId: string, documentId: string) =>
    `${paths.document(courseId, documentId)}/merge`,
  dismissNotice: (courseId: string, documentId: string) =>
    `${paths.document(courseId, documentId)}/notices/dismiss`,
  original: (courseId: string, documentId: string, versionId: string) =>
    `${paths.document(courseId, documentId)}/original?version=${encodeURIComponent(versionId)}`,
  documentPassages: (
    courseId: string,
    documentId: string,
    offset: number,
    versionId?: string,
    textReadId?: string,
  ) => {
    const params = new URLSearchParams({ offset: String(offset) });
    if (versionId) params.set("version", versionId);
    if (textReadId) params.set("textRead", textReadId);
    return `${paths.document(courseId, documentId)}/passages?${params}`;
  },
  conflicts: (courseId: string) => `/courses/${seg(courseId)}/conflicts`,
  passages: (courseId: string) => `/courses/${seg(courseId)}/passages`,
  ask: (courseId: string) => `/courses/${seg(courseId)}/ask`,
  askHarness: () => "/ask",
  hits: (courseId: string, query: string, limit: number) =>
    `/courses/${seg(courseId)}/hits?q=${encodeURIComponent(query)}&limit=${limit}`,
  job: (jobId: string) => `/jobs/${seg(jobId)}`,
  retry: (jobId: string) => `/jobs/${seg(jobId)}/retry`,
};

function seg(id: string): string {
  return encodeURIComponent(id);
}

// Base64 the way the server's `Buffer.from(value, "base64")` reads it. Works
// in the browser, where there is no Buffer. Chunked so a large file does not
// overflow the argument list of `String.fromCharCode`.
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let start = 0; start < bytes.length; start += chunk) {
    binary += String.fromCharCode(...bytes.subarray(start, start + chunk));
  }
  return btoa(binary);
}

export type LibraryApi = ReturnType<typeof createLibraryApi>;

// `base` is empty on the page (same origin as the library). Tests pass
// `http://127.0.0.1:<port>`.
export function createLibraryApi(base = "", fetcher: typeof fetch = fetch) {
  async function call<T>(
    path: string,
    init: RequestInit | undefined,
    read: (response: Response) => Promise<T>,
  ): Promise<ApiResult<T>> {
    let response: Response;
    try {
      response = await fetcher(base + path, init);
    } catch {
      return { kind: "error", message: LIBRARY_UNREACHABLE };
    }
    try {
      if (response.ok) {
        return { kind: "ok", value: await read(response) };
      }
      const body = (await response.json().catch(() => null)) as {
        error?: unknown;
        revision?: unknown;
        copies?: unknown;
        documentRevision?: unknown;
        currentVersionId?: unknown;
      } | null;
      if (response.status === 404) {
        return { kind: "not-found" };
      }
      if (response.status === 409 && typeof body?.revision === "number") {
        return {
          kind: "conflict",
          revision: body.revision,
          ...(typeof body.copies === "number" ? { copies: body.copies } : {}),
          ...(typeof body.documentRevision === "number"
            ? { documentRevision: body.documentRevision }
            : {}),
          ...(body.currentVersionId === null || typeof body.currentVersionId === "string"
            ? { currentVersionId: body.currentVersionId }
            : {}),
        };
      }
      const message =
        typeof body?.error === "string" && body.error !== ""
          ? body.error
          : `The library answered ${response.status} ${response.statusText}.`.trim();
      return { kind: "error", message };
    } catch {
      return { kind: "error", message: "The library sent an answer the page could not read." };
    }
  }

  const json = <T>(response: Response) => response.json() as Promise<T>;
  const post = (body: unknown): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  // Unwraps the `{ found: true, value }` body of the course-scoped reads.
  const found = async <T>(response: Response) =>
    ((await response.json()) as { value: T }).value;

  return {
    // US-02. `stored: false` comes back as ok, with the library's reason.
    save(request: SaveRequest) {
      return call<SaveResult>(
        paths.saves(),
        post({
          place: request.place,
          bytesBase64: bytesToBase64(request.bytes),
          course: request.course,
        }),
        json,
      );
    },
    // US-09, US-10. Sends every field. A stale revision comes back as `conflict`.
    editMetadata(documentId: string, metadata: DocumentMetadata) {
      return call<MetadataSaved>(paths.metadata(documentId), post(metadata), json);
    },
    // Follow-up Step 1. Removes the document and every saved copy of it. A
    // document that is already gone is `not-found`. If `expectedCopies` is
    // given and more copies arrived, returns `conflict` with the new count.
    removeDocument(
      documentId: string,
      expectedCopies?: number,
      expected?: {
        expectedRevision?: number;
        expectedCurrentVersionId?: string | null;
      },
    ) {
      const payload: {
        expectedCopies?: number;
        expectedRevision?: number;
        expectedCurrentVersionId?: string | null;
      } = {};
      if (expectedCopies !== undefined) payload.expectedCopies = expectedCopies;
      if (expected?.expectedRevision !== undefined) {
        payload.expectedRevision = expected.expectedRevision;
      }
      if (expected?.expectedCurrentVersionId !== undefined) {
        payload.expectedCurrentVersionId = expected.expectedCurrentVersionId;
      }
      return call<{ removed: true }>(
        paths.remove(documentId),
        post(payload),
        json,
      );
    },
    // US-09. Only for an unfiled document; a filed or missing one is `not-found`.
    filingSuggestion(documentId: string) {
      return call<FilingResult>(paths.filingSuggestion(documentId), undefined, found);
    },
    listInbox() {
      return call<StoredDocument[]>(paths.inbox(), undefined, json);
    },
    listCourses() {
      return call<Course[]>(paths.courses(), undefined, json);
    },
    createCourses(courses: ReadonlyArray<{ title: string }>) {
      return call<{ created: Course[]; courses: Course[] }>(
        paths.courses(),
        post({ courses }),
        json,
      );
    },
    // Step 7. A course the library does not have is `not-found`; a course
    // with no files is an empty list.
    listCourseDocuments(courseId: string) {
      return call<StoredDocument[]>(paths.courseDocuments(courseId), undefined, found);
    },
    readDocument(courseId: string, documentId: string) {
      return call<StoredDocument>(paths.document(courseId, documentId), undefined, found);
    },
    readHistory(courseId: string, documentId: string) {
      return call<StoredVersion[]>(paths.history(courseId, documentId), undefined, found);
    },
    readMergeCandidates(courseId: string, documentId: string) {
      return call<{ candidates: MergeCandidate[] }>(
        paths.mergeCandidates(courseId, documentId),
        undefined,
        json,
      );
    },
    mergeDocument(
      courseId: string,
      documentId: string,
      sourceDocumentId: string,
      expectedTargetVersionId: string | null = null,
      expectedSourceVersionId: string | null = null,
      expectedTargetRevision = 0,
      expectedSourceRevision = 0,
      metadataChoices?: {
        title?: "target" | "source";
        folder?: "target" | "source";
        authorityNote?: "target" | "source";
      },
    ) {
      return call<{ merged: true; documentId: string }>(
        paths.mergeDocument(courseId, documentId),
        post({
          sourceDocumentId,
          expectedTargetVersionId,
          expectedSourceVersionId,
          expectedTargetRevision,
          expectedSourceRevision,
          ...(metadataChoices ? { metadataChoices } : {}),
        }),
        json,
      );
    },
    dismissNotice(courseId: string, documentId: string, kind = "same-document-flag") {
      return call<{ dismissed: boolean }>(
        paths.dismissNotice(courseId, documentId),
        post({ kind }),
        json,
      );
    },
    readOriginal(courseId: string, documentId: string, versionId: string) {
      return call<Uint8Array>(
        paths.original(courseId, documentId, versionId),
        undefined,
        async (response) => new Uint8Array(await response.arrayBuffer()),
      );
    },
    // The saved reading copy of one file, page by page. Used where the
    // original cannot be laid out in the page, such as Word and PowerPoint.
    readDocumentPassages(
      courseId: string,
      documentId: string,
      offset = 0,
      versionId?: string,
      textReadId?: string,
    ) {
      return call<{
        items: Array<{ quote: string }>;
        totalPassages: number;
        nextOffset: number | null;
        textReadId: string | null;
        reason: string | null;
      }>(paths.documentPassages(courseId, documentId, offset, versionId, textReadId), undefined, found);
    },
    // Step 7. Deadlines, exam dates, and exam places for one course, with
    // every file's claim and quote. A course the library does not have is
    // `not-found`.
    readConflicts(courseId: string) {
      return call<CourseConflicts>(paths.conflicts(courseId), undefined, found);
    },
    // Step 7a. Keyword search over the course's read text. `index_unavailable`
    // means the search cannot be read right now, not that nothing matched.
    searchText(courseId: string, query: string, limit = SEARCH_LIMIT) {
      return call<SearchResult>(paths.hits(courseId, query, limit), undefined, json);
    },
    // Step 10. The quoted words of passages by their refs. A ref that is no
    // longer in this course comes back in `missing`.
    readPassages(courseId: string, refs: EvidenceRef[]) {
      return call<FetchResult>(paths.passages(courseId), post({ refs }), json);
    },
    // Step 10 (US-26). One question, one result. `questionId` is the page's
    // request id. A course the library does not have is `not-found`.
    ask(courseId: string, questionId: string, text: string) {
      return call<AskResult>(paths.ask(courseId), post({ questionId, text }), json);
    },
    // The harness. `courses` null omits the field, which reads every course.
    // One id or several is the set the screen selected.
    askHarness(questionId: string, text: string, courses: string[] | null) {
      const body = courses === null ? { questionId, text } : { questionId, text, courses };
      return call<HarnessResult>(paths.askHarness(), post(body), json);
    },
    getJob(jobId: string) {
      return call<LibraryJob>(paths.job(jobId), undefined, json);
    },
    // US-23. Can be pressed any number of times.
    retryJob(jobId: string) {
      return call<LibraryJob>(paths.retry(jobId), { method: "POST" }, json);
    },
  };
}
