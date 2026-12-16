import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createAsk } from "./ask.ts";
import { runAskHarness } from "./ask-harness.ts";
import { SAVE_BODY_MAX_BYTES } from "../capture-size.ts";
import type { CourseGate } from "./course-gate.ts";
import type { Course, DocumentMetadata, SourcePlace } from "./domain.ts";
import type { ModelGateway } from "./gateways/contracts.ts";
import type { JobRunner } from "./jobs.ts";
import { modelNotConnected } from "./knowledge/build.ts";
import { readConflicts } from "./knowledge/conflicts.ts";
import { trackFactsBuild } from "./knowledge/facts-build-flight.ts";
import { deadlineQuery, readDeadlines } from "./knowledge/deadlines.ts";
import { readFilingSuggestion } from "./knowledge/filing.ts";
import { readDocumentPassages } from "./query/document-passages.ts";
import { fetchPassages, searchCourse } from "./query/word-search.ts";
import type { LibraryStore } from "./store.ts";
import { serveUi } from "../ui/serve.ts";

export const LIBRARY_HOST = "127.0.0.1";
export const LIBRARY_PORT = 4310;

export function portTakenMessage(port: number): string {
  return `Port ${port} is already in use. The library did not start.`;
}

type LibraryApp = {
  store: LibraryStore;
  gate: CourseGate;
  jobs: JobRunner;
  // The local model for filing suggestions (Step 11a). Without one the
  // suggestion route answers `no-model`.
  gateway?: ModelGateway;
};

export function startLibraryServer(
  app: LibraryApp,
  port: number,
  host = LIBRARY_HOST,
): Promise<{ port: number; close(): Promise<void> }> {
  const ask = createAsk(app.store, app.gateway ?? modelNotConnected);
  let boundPort = port;
  const server = createServer((request, response) => {
    void handle(app, ask, request, response, boundPort);
  });
  return new Promise((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") {
        reject(new Error(portTakenMessage(port)));
        return;
      }
      reject(error);
    });
    server.listen(port, host, () => {
      const address = server.address();
      boundPort =
        typeof address === "object" && address ? address.port : port;
      resolve({
        port: boundPort,
        close: () =>
          new Promise((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
          }),
      });
    });
  });
}

function isSameLoopbackOrigin(value: string, boundPort: number): boolean {
  try {
    const parsed = new URL(value);
    const normalizedHost = parsed.hostname.replace(/^\[|\]$/g, "");
    const effectivePort = parsed.port === "" ? "80" : parsed.port;
    return (
      parsed.protocol === "http:" &&
      ["127.0.0.1", "::1", "localhost"].includes(normalizedHost) &&
      effectivePort === String(boundPort)
    );
  } catch {
    return false;
  }
}

const MAX_ASK_BODY_BYTES = 64 * 1024;

class RequestTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestTooLargeError";
  }
}

function isAllowedBrowserJsonPost(
  request: IncomingMessage,
  boundPort: number,
): boolean {
  const secFetchSite = request.headers["sec-fetch-site"];
  if (typeof secFetchSite === "string" && secFetchSite !== "same-origin") {
    return false;
  }
  const origin = request.headers.origin;
  if (typeof origin === "string" && !isSameLoopbackOrigin(origin, boundPort)) {
    return false;
  }
  const referer = request.headers.referer;
  if (typeof referer === "string" && !isSameLoopbackOrigin(referer, boundPort)) {
    return false;
  }
  const contentType = request.headers["content-type"] ?? "";
  const mime = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (mime !== "application/json") {
    return false;
  }
  return true;
}

async function handle(
  app: LibraryApp,
  ask: ReturnType<typeof createAsk>,
  request: IncomingMessage,
  response: ServerResponse,
  boundPort: number,
): Promise<void> {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    if (request.method === "GET" && (await serveUi(path, response))) return;
    if (request.method === "POST" && path === "/saves") {
      await save(app, request, response);
      return;
    }
    const metadata = path.match(/^\/documents\/([^/]+)\/metadata$/);
    if (request.method === "POST" && metadata) {
      await editMetadata(app, decode(metadata[1]), request, response);
      return;
    }
    // Follow-up plan Step 1: remove one document and what belongs only to it.
    const remove = path.match(/^\/documents\/([^/]+)\/remove$/);
    if (request.method === "POST" && remove) {
      if (!isAllowedBrowserJsonPost(request, boundPort)) {
        sendJson(response, 403, {
          error: "Cross-origin removal requests are not allowed.",
        });
        return;
      }
      const rawBody = (await readBody(request)).trim();
      let expectedCopies: number | undefined;
      let expectedRevision: number | undefined;
      let expectedCurrentVersionId: string | null | undefined;
      if (rawBody !== "") {
        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          sendJson(response, 400, { error: "Invalid JSON body." });
          return;
        }
        if (typeof parsedBody !== "object" || parsedBody === null || Array.isArray(parsedBody)) {
          sendJson(response, 400, { error: "Removal request body must be a JSON object." });
          return;
        }
        const bodyObj = parsedBody as {
          expectedCopies?: unknown;
          expectedRevision?: unknown;
          expectedCurrentVersionId?: unknown;
        };
        if (bodyObj.expectedCopies !== undefined) {
          if (
            typeof bodyObj.expectedCopies !== "number" ||
            !Number.isSafeInteger(bodyObj.expectedCopies) ||
            bodyObj.expectedCopies < 0
          ) {
            sendJson(response, 400, { error: "expectedCopies must be a non-negative integer." });
            return;
          }
          expectedCopies = bodyObj.expectedCopies;
        }
        if (bodyObj.expectedRevision !== undefined) {
          if (
            typeof bodyObj.expectedRevision !== "number" ||
            !Number.isSafeInteger(bodyObj.expectedRevision) ||
            bodyObj.expectedRevision < 0
          ) {
            sendJson(response, 400, { error: "expectedRevision must be a non-negative integer." });
            return;
          }
          expectedRevision = bodyObj.expectedRevision;
        }
        if (bodyObj.expectedCurrentVersionId !== undefined) {
          if (
            bodyObj.expectedCurrentVersionId !== null &&
            typeof bodyObj.expectedCurrentVersionId !== "string"
          ) {
            sendJson(response, 400, { error: "expectedCurrentVersionId must be a string or null." });
            return;
          }
          expectedCurrentVersionId = bodyObj.expectedCurrentVersionId;
        }
      }
      const removed = app.store.removeDocumentChecked(decode(remove[1]), {
        expectedCopies,
        expectedRevision,
        expectedCurrentVersionId,
      });
      if (removed.removed) {
        sendJson(response, 200, { removed: true });
      } else if (removed.reason === "conflict") {
        sendJson(response, 409, {
          error: "This file changed after you opened confirmation.",
          revision: removed.copies,
          copies: removed.copies,
          documentRevision: removed.revision,
          currentVersionId: removed.currentVersionId,
        });
      } else {
        sendJson(response, 404, { found: false });
      }
      return;
    }
    // Follow-up plan Step 3: has this (cleaned) web address been saved?
    if (request.method === "GET" && path === "/places") {
      const address = url.searchParams.get("address") ?? "";
      if (address === "") {
        sendJson(response, 400, { error: "The lookup needs an address." });
        return;
      }
      const place = app.store.findWebPlace(address);
      sendJson(response, place ? 200 : 404, place ?? { found: false });
      return;
    }
    if (request.method === "GET" && path === "/inbox") {
      sendJson(response, 200, app.gate.listInbox());
      return;
    }
    if (request.method === "GET" && path === "/courses") {
      sendJson(response, 200, app.gate.listCourses());
      return;
    }
    if (request.method === "POST" && path === "/courses") {
      if (!isAllowedBrowserJsonPost(request, boundPort)) {
        sendJson(response, 403, {
          error: "Cross-origin course creation requests are not allowed.",
        });
        return;
      }
      await postCourses(app, request, response);
      return;
    }
    const courseDocuments = path.match(/^\/courses\/([^/]+)\/documents$/);
    if (request.method === "GET" && courseDocuments) {
      sendRead(
        response,
        app.gate.listCourseDocuments(decode(courseDocuments[1])),
      );
      return;
    }
    const mergeCandidates = path.match(
      /^\/courses\/([^/]+)\/documents\/([^/]+)\/merge-candidates$/,
    );
    if (request.method === "GET" && mergeCandidates) {
      const courseId = decode(mergeCandidates[1]);
      const documentId = decode(mergeCandidates[2]);
      const doc = app.gate.readDocument(courseId, documentId);
      if (!doc.found) {
        sendJson(response, 404, { found: false });
        return;
      }
      sendJson(response, 200, {
        candidates: app.store.findMergeCandidates(courseId, documentId),
      });
      return;
    }
    const mergeDocument = path.match(
      /^\/courses\/([^/]+)\/documents\/([^/]+)\/merge$/,
    );
    if (request.method === "POST" && mergeDocument) {
      if (!isAllowedBrowserJsonPost(request, boundPort)) {
        sendJson(response, 403, {
          error: "Cross-origin merge requests are not allowed.",
        });
        return;
      }
      await postMergeDocument(
        app,
        decode(mergeDocument[1]),
        decode(mergeDocument[2]),
        request,
        response,
      );
      return;
    }
    const dismissNotice = path.match(
      /^\/courses\/([^/]+)\/documents\/([^/]+)\/notices\/dismiss$/,
    );
    if (request.method === "POST" && dismissNotice) {
      if (!isAllowedBrowserJsonPost(request, boundPort)) {
        sendJson(response, 403, {
          error: "Cross-origin notice requests are not allowed.",
        });
        return;
      }
      await postDismissNotice(
        app,
        decode(dismissNotice[1]),
        decode(dismissNotice[2]),
        request,
        response,
      );
      return;
    }
    const history = path.match(
      /^\/courses\/([^/]+)\/documents\/([^/]+)\/history$/,
    );
    if (request.method === "GET" && history) {
      sendRead(
        response,
        app.gate.readHistory(decode(history[1]), decode(history[2])),
      );
      return;
    }
    const original = path.match(
      /^\/courses\/([^/]+)\/documents\/([^/]+)\/original$/,
    );
    if (request.method === "GET" && original) {
      const result = app.gate.readOriginal(
        decode(original[1]),
        decode(original[2]),
        url.searchParams.get("version") ?? "",
      );
      if (!result.found) {
        sendJson(response, 404, { found: false });
        return;
      }
      response.writeHead(200, { "content-type": "application/octet-stream" });
      response.end(Buffer.from(result.value));
      return;
    }
    const asked = path.match(/^\/courses\/([^/]+)\/ask$/);
    if (request.method === "POST" && asked) {
      await postAsk(ask, decode(asked[1]), request, response);
      return;
    }
    const filing = path.match(/^\/documents\/([^/]+)\/filing-suggestion$/);
    if (request.method === "GET" && filing) {
      sendRead(
        response,
        await readFilingSuggestion(
          app.store,
          app.gateway ?? modelNotConnected,
          decode(filing[1]),
        ),
      );
      return;
    }
    if (request.method === "POST" && path === "/ask") {
      if (!isAllowedBrowserJsonPost(request, boundPort)) {
        sendJson(response, 403, {
          error: "Cross-origin Ask requests are not allowed.",
        });
        return;
      }
      await postHarness(app.store, app.gateway ?? modelNotConnected, request, response);
      return;
    }
    if (request.method === "GET" && path === "/deadlines") {
      const parsed = deadlineQuery(url.searchParams);
      if (!parsed.ok) {
        sendJson(response, 400, { error: parsed.error });
        return;
      }
      sendRead(response, readDeadlines(app.store, parsed.query));
      return;
    }
    const conflicts = path.match(/^\/courses\/([^/]+)\/conflicts$/);
    if (request.method === "GET" && conflicts) {
      sendRead(response, readConflicts(app.store, decode(conflicts[1])));
      return;
    }
    const search = path.match(/^\/courses\/([^/]+)\/search$/);
    if (request.method === "GET" && search) {
      sendJson(
        response,
        200,
        app.gate.search(decode(search[1]), url.searchParams.get("q") ?? ""),
      );
      return;
    }
    // Keyword search and exact passage fetch (plan Step 7a). Both return
    // Xiaolong's `SearchResult` and `FetchResult` unchanged, with no wrapper:
    // Safi's MCP tools and the page read them as they are.
    const hits = path.match(/^\/courses\/([^/]+)\/hits$/);
    if (request.method === "GET" && hits) {
      const limit = url.searchParams.get("limit");
      sendJson(
        response,
        200,
        searchCourse(app.store, {
          courseId: decode(hits[1]),
          query: url.searchParams.get("q") ?? "",
          limit: limit ? Number(limit) : undefined,
        }),
      );
      return;
    }
    const passages = path.match(/^\/courses\/([^/]+)\/passages$/);
    if (request.method === "POST" && passages) {
      const body: unknown = JSON.parse(await readBody(request));
      if (!isRecord(body) || !Array.isArray(body.refs)) {
        sendJson(response, 400, { error: "The fetch needs a list of refs." });
        return;
      }
      sendJson(
        response,
        200,
        fetchPassages(app.store, {
          courseId: decode(passages[1]),
          refs: body.refs,
        }),
      );
      return;
    }
    const documentPassages = path.match(
      /^\/courses\/([^/]+)\/documents\/([^/]+)\/passages$/,
    );
    if (request.method === "GET" && documentPassages) {
      const offsetParam = url.searchParams.get("offset");
      const limitParam = url.searchParams.get("limit");
      const offset =
        offsetParam !== null && /^\d+$/.test(offsetParam)
          ? Number(offsetParam)
          : undefined;
      const limit =
        limitParam !== null && /^\d+$/.test(limitParam)
          ? Number(limitParam)
          : undefined;
      const versionId = url.searchParams.get("version") || undefined;
      const textReadId = url.searchParams.get("textRead") || undefined;
      sendRead(
        response,
        readDocumentPassages(
          app.store,
          decode(documentPassages[1]),
          decode(documentPassages[2]),
          { offset, limit, versionId, textReadId },
        ),
      );
      return;
    }
    const document = path.match(/^\/courses\/([^/]+)\/documents\/([^/]+)$/);
    if (request.method === "GET" && document) {
      sendRead(
        response,
        app.gate.readDocument(decode(document[1]), decode(document[2])),
      );
      return;
    }
    const retry = path.match(/^\/jobs\/([^/]+)\/retry$/);
    if (request.method === "POST" && retry) {
      const jobId = decode(retry[1]);
      if (!app.store.getJob(jobId)) {
        sendJson(response, 404, { found: false });
        return;
      }
      await app.jobs.retry(jobId);
      sendJson(response, 200, app.store.getJob(jobId));
      return;
    }
    const job = path.match(/^\/jobs\/([^/]+)$/);
    if (request.method === "GET" && job) {
      const found = app.store.getJob(decode(job[1]));
      sendJson(response, found ? 200 : 404, found ?? { found: false });
      return;
    }
    sendJson(response, 404, { found: false });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The library could not complete that request.";
    sendJson(response, error instanceof RequestTooLargeError ? 413 : 400, { error: message });
  }
}

async function editMetadata(
  app: LibraryApp,
  documentId: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const parsed = parseMetadata(JSON.parse(await readBody(request)));
  if (!parsed.ok) {
    sendJson(response, 400, { error: parsed.error });
    return;
  }
  const before = app.store.getDocument(documentId);
  const result = app.store.updateMetadata(documentId, parsed.value);
  if (result.kind === "missing") {
    sendJson(response, 404, { found: false });
    return;
  }
  if (result.kind === "conflict") {
    sendJson(response, 409, {
      error: "revision-conflict",
      revision: result.revision,
    });
    return;
  }
  if (result.kind === "invalid") {
    sendJson(response, 400, {
      error: "An inbox document cannot have a folder.",
    });
    return;
  }
  // A file read while it was in the Inbox has no course facts. Filing it is
  // the moment those facts can be built. A title edit of a filed file is not.
  const filedCourseId =
    result.document.courseId && result.document.courseId !== before?.courseId
      ? result.document.courseId
      : null;
  sendJson(response, 200, {
    documentId: result.document.id,
    revision: result.document.revision,
    courseId: result.document.courseId,
    title: result.document.documentTitle,
    folder: result.document.folder,
    tags: result.document.tags,
    authorityNote: result.document.authorityNote,
  });
  if (filedCourseId && result.document.currentVersionId) {
    const read = app.store.listCitablePassagesWithRead(result.document.currentVersionId);
    if (read.textReadId) {
      void trackFactsBuild(
        app.store,
        app.gateway ?? modelNotConnected,
        result.document.id,
        result.document.currentVersionId,
      );
    }
  }
}

function parseMetadata(
  body: unknown,
): { ok: true; value: DocumentMetadata } | { ok: false; error: string } {
  if (
    !isRecord(body) ||
    !("title" in body) ||
    !("folder" in body) ||
    !("tags" in body) ||
    !("authorityNote" in body) ||
    !("course" in body) ||
    !("expectedRevision" in body)
  ) {
    return {
      ok: false,
      error:
        "The metadata edit must include title, folder, tags, authorityNote, course, and expectedRevision.",
    };
  }
  if (
    typeof body.title !== "string" ||
    typeof body.folder !== "string" ||
    typeof body.authorityNote !== "string" ||
    typeof body.expectedRevision !== "number"
  ) {
    return {
      ok: false,
      error: "Title, folder, and authority note must be strings.",
    };
  }
  if (
    !Array.isArray(body.tags) ||
    body.tags.some((tag) => typeof tag !== "string")
  ) {
    return { ok: false, error: "Tags must be a list of strings." };
  }
  const course = parseCourse(body.course);
  if (course === undefined) {
    return { ok: false, error: "Course must be null or an id and a title." };
  }
  if (course === null && body.folder !== "") {
    return { ok: false, error: "An inbox document cannot have a folder." };
  }
  return {
    ok: true,
    value: {
      title: body.title,
      folder: body.folder,
      tags: body.tags,
      authorityNote: body.authorityNote,
      course,
      expectedRevision: body.expectedRevision,
    },
  };
}

function parseCourse(value: unknown): Course | null | undefined {
  if (value === null) {
    return null;
  }
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    value.id === "" ||
    value.title === ""
  ) {
    return undefined;
  }
  return { id: value.id, title: value.title };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonObjectBody(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<Record<string, unknown> | null> {
  let raw: string;
  try {
    raw = await readBody(request, MAX_ASK_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestTooLargeError) {
      sendJson(response, 413, { error: "The request body is too large." });
      return null;
    }
    throw error;
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    sendJson(response, 400, { error: "Invalid JSON body." });
    return null;
  }
  if (!isRecord(body)) {
    sendJson(response, 400, { error: "Request body must be a JSON object." });
    return null;
  }
  return body;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function parseMetadataChoices(value: unknown):
  | { title?: "target" | "source"; folder?: "target" | "source"; authorityNote?: "target" | "source" }
  | undefined {
  if (value === undefined) return {};
  if (!isRecord(value)) return undefined;
  const out: {
    title?: "target" | "source";
    folder?: "target" | "source";
    authorityNote?: "target" | "source";
  } = {};
  for (const key of ["title", "folder", "authorityNote"] as const) {
    const choice = value[key];
    if (choice === undefined) continue;
    if (choice !== "target" && choice !== "source") return undefined;
    out[key] = choice;
  }
  return out;
}

async function postMergeDocument(
  app: LibraryApp,
  courseId: string,
  documentId: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await readJsonObjectBody(request, response);
  if (!body) return;
  if (typeof body.sourceDocumentId !== "string" || body.sourceDocumentId.trim() === "") {
    sendJson(response, 400, { error: "Merge needs a sourceDocumentId." });
    return;
  }
  if (
    !isNullableString(body.expectedTargetVersionId) ||
    !isNullableString(body.expectedSourceVersionId)
  ) {
    sendJson(response, 400, {
      error: "Merge needs expectedTargetVersionId and expectedSourceVersionId.",
    });
    return;
  }
  if (
    !Number.isSafeInteger(body.expectedTargetRevision) ||
    !Number.isSafeInteger(body.expectedSourceRevision)
  ) {
    sendJson(response, 400, {
      error: "Merge needs expectedTargetRevision and expectedSourceRevision.",
    });
    return;
  }
  const expectedTargetRevision = body.expectedTargetRevision as number;
  const expectedSourceRevision = body.expectedSourceRevision as number;
  const metadataChoices = parseMetadataChoices(body.metadataChoices);
  if (metadataChoices === undefined) {
    sendJson(response, 400, { error: "Invalid metadataChoices." });
    return;
  }
  const sourceDocumentId = body.sourceDocumentId;
  if (sourceDocumentId === documentId) {
    sendJson(response, 400, { error: "Cannot merge a document with itself." });
    return;
  }
  try {
    const result = app.store.mergeInto(
      documentId,
      sourceDocumentId,
      "This file was combined with a matching saved file. Both saved links and versions are kept here.",
      {
        keepTargetCurrent: true,
        clearSameDocumentFlags: true,
        metadataChoices,
        validate: {
          courseId,
          expectedTargetVersionId: body.expectedTargetVersionId,
          expectedSourceVersionId: body.expectedSourceVersionId,
          expectedTargetRevision,
          expectedSourceRevision,
        },
      },
    );
    if (!result.ok) {
      if (result.reason === "not-found") {
        sendJson(response, 404, { error: "Document not found in this course." });
        return;
      }
      sendJson(response, 409, {
        error: "One of the files changed while the dialog was open. Review the updated matches.",
        revision: result.revision ?? 0,
      });
      return;
    }
    sendJson(response, 200, { merged: true, documentId });
  } catch (error) {
    console.error("Failed to merge documents:", error);
    sendJson(response, 500, { error: "Could not combine the documents." });
  }
}

async function postDismissNotice(
  app: LibraryApp,
  courseId: string,
  documentId: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await readJsonObjectBody(request, response);
  if (!body) return;
  if (body.kind !== undefined && body.kind !== "same-document-flag") {
    sendJson(response, 400, { error: "Only same-document-flag notices can be dismissed." });
    return;
  }
  const doc = app.gate.readDocument(courseId, documentId);
  if (!doc.found) {
    sendJson(response, 404, { found: false });
    return;
  }
  const dismissed = app.store.dismissNotice(courseId, documentId, "same-document-flag");
  sendJson(response, 200, { dismissed });
}

async function postCourses(
  app: LibraryApp,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await readJsonObjectBody(request, response);
  if (!body) return;
  const rawList = Array.isArray(body.courses)
    ? body.courses
    : typeof body.title === "string"
      ? [{ title: body.title }]
      : null;
  if (!rawList || rawList.length === 0) {
    sendJson(response, 400, {
      error: "Include at least one course with a non-empty title.",
    });
    return;
  }
  const entries: Array<{ title: string }> = [];
  for (const item of rawList) {
    if (!isRecord(item) || typeof item.title !== "string") {
      sendJson(response, 400, {
        error: "Each course must include a string title.",
      });
      return;
    }
    const title = item.title.trim();
    if (title === "") {
      sendJson(response, 400, {
        error: "Course titles cannot be blank.",
      });
      return;
    }
    entries.push({ title });
  }
  try {
    const result = app.store.createCourses(entries);
    sendJson(response, result.created.length > 0 ? 201 : 200, result);
  } catch {
    sendJson(response, 500, { error: "The library could not save the courses." });
  }
}

async function save(
  app: LibraryApp,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = JSON.parse(await readBody(request)) as {
    place?: SourcePlace;
    canvasAttachment?: boolean;
    bytesBase64?: string;
    course?: Course | null;
    failureReason?: string | null;
  };
  if (
    !body.place ||
    (body.place.kind !== "web" && body.place.kind !== "local")
  ) {
    sendJson(response, 400, {
      error: "The save needs a web address or a remembered local file.",
    });
    return;
  }
  const result = app.store.save({
    place: body.place,
    canvasAttachment: body.canvasAttachment === true,
    bytes: decodeBytes(body.bytesBase64 ?? ""),
    course: body.course ?? null,
    failureReason: body.failureReason ?? null,
    day: new Date().toISOString().slice(0, 10),
  });
  sendJson(response, result.stored ? 201 : 200, result);
  if (result.stored && result.jobId) {
    void app.jobs.schedule(result.jobId);
  }
}

async function postHarness(
  store: LibraryStore,
  gateway: ModelGateway,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const raw = await readBody(request, MAX_ASK_BODY_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    sendJson(response, 400, { error: "Invalid JSON body." });
    return;
  }
  if (
    !isRecord(body) ||
    typeof body.questionId !== "string" ||
    typeof body.text !== "string"
  ) {
    sendJson(response, 400, {
      error: "The question needs a questionId and text.",
    });
    return;
  }
  const courses = body.courses;
  if (
    courses !== undefined &&
    (!Array.isArray(courses) ||
      courses.length === 0 ||
      courses.some((id) => typeof id !== "string" || id.trim() === ""))
  ) {
    sendJson(response, 400, {
      error: "courses must be a non-empty list of course ids.",
    });
    return;
  }
  sendJson(
    response,
    200,
    await runAskHarness(store, gateway, {
      questionId: body.questionId,
      text: body.text,
      courses: courses === undefined ? null : [...new Set(courses as string[])],
    }),
  );
}

async function postAsk(
  ask: ReturnType<typeof createAsk>,
  courseId: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const reserved = ask.begin(courseId);
  let body: unknown;
  try {
    body = JSON.parse(await readBody(request));
  } catch {
    ask.release(courseId, reserved.token);
    sendJson(response, 400, {
      error: "The question needs a questionId and text.",
    });
    return;
  }
  if (
    !isRecord(body) ||
    typeof body.questionId !== "string" ||
    body.questionId === "" ||
    typeof body.text !== "string"
  ) {
    ask.release(courseId, reserved.token);
    sendJson(response, 400, {
      error: "The question needs a questionId and text.",
    });
    return;
  }
  const result = await ask.ask(
    courseId,
    body.questionId,
    body.text,
    reserved.token,
  );
  if ("found" in result) {
    ask.release(courseId, reserved.token);
    sendJson(response, 404, { found: false });
    return;
  }
  sendJson(response, 200, result);
}

function sendRead(
  response: ServerResponse,
  result: { found: boolean; value?: unknown },
): void {
  if (!result.found) {
    sendJson(response, 404, { found: false });
    return;
  }
  sendJson(response, 200, result);
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function decode(value: string): string {
  return decodeURIComponent(value);
}

function decodeBytes(value: string): Uint8Array {
  if (value === "") {
    return new Uint8Array();
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new Error("The file bytes are not valid base64.");
  }
  return new Uint8Array(Buffer.from(value, "base64"));
}

function readBody(
  request: IncomingMessage,
  maxBytes = SAVE_BODY_MAX_BYTES,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    request.on("data", (chunk: Buffer) => {
      if (settled) return;
      size += chunk.byteLength;
      if (size > maxBytes) {
        settled = true;
        reject(
          new RequestTooLargeError(
            maxBytes === MAX_ASK_BODY_BYTES
              ? "The question request is too large."
              : "The save is larger than 11 MB.",
          ),
        );
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (!settled) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}
