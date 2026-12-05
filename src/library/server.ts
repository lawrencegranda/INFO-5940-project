import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { CourseGate } from "./course-gate.ts";
import type { Course, SourcePlace } from "./domain.ts";
import type { JobRunner } from "./jobs.ts";
import type { LibraryStore } from "./store.ts";

export const LIBRARY_HOST = "127.0.0.1";
export const LIBRARY_PORT = 4310;

export function portTakenMessage(port: number): string {
  return `Port ${port} is already in use. The library did not start.`;
}

type LibraryApp = {
  store: LibraryStore;
  gate: CourseGate;
  jobs: JobRunner;
};

export function startLibraryServer(
  app: LibraryApp,
  port: number,
  host = LIBRARY_HOST,
): Promise<{ port: number; close(): Promise<void> }> {
  const server = createServer((request, response) => {
    void handle(app, request, response);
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
      const bound = typeof address === "object" && address ? address.port : port;
      resolve({
        port: bound,
        close: () =>
          new Promise((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
          }),
      });
    });
  });
}

async function handle(app: LibraryApp, request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    if (request.method === "POST" && path === "/saves") {
      await save(app, request, response);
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
    const history = path.match(/^\/courses\/([^/]+)\/documents\/([^/]+)\/history$/);
    if (request.method === "GET" && history) {
      sendRead(response, app.gate.readHistory(decode(history[1]), decode(history[2])));
      return;
    }
    const original = path.match(/^\/courses\/([^/]+)\/documents\/([^/]+)\/original$/);
    if (request.method === "GET" && original) {
      const result = app.gate.readOriginal(decode(original[1]), decode(original[2]), url.searchParams.get("version") ?? "");
      if (!result.found) {
        sendJson(response, 404, { found: false });
        return;
      }
      response.writeHead(200, { "content-type": "application/octet-stream" });
      response.end(Buffer.from(result.value));
      return;
    }
    const search = path.match(/^\/courses\/([^/]+)\/search$/);
    if (request.method === "GET" && search) {
      sendJson(response, 200, app.gate.search(decode(search[1]), url.searchParams.get("q") ?? ""));
      return;
    }
    const document = path.match(/^\/courses\/([^/]+)\/documents\/([^/]+)$/);
    if (request.method === "GET" && document) {
      sendRead(response, app.gate.readDocument(decode(document[1]), decode(document[2])));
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
    const message = error instanceof Error ? error.message : "The library could not complete that request.";
    sendJson(response, 400, { error: message });
  }
}

async function save(app: LibraryApp, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const body = JSON.parse(await readBody(request)) as {
    place?: SourcePlace;
    bytesBase64?: string;
    course?: Course | null;
    failureReason?: string | null;
  };
  if (!body.place || (body.place.kind !== "web" && body.place.kind !== "local")) {
    sendJson(response, 400, { error: "The save needs a web address or a remembered local file." });
    return;
  }
  const result = app.store.save({
    place: body.place,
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

function sendRead(response: ServerResponse, result: { found: boolean; value?: unknown }): void {
  if (!result.found) {
    sendJson(response, 404, { found: false });
    return;
  }
  sendJson(response, 200, result);
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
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

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > 16_000_000) {
        reject(new Error("The save is larger than 16 MB."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}
