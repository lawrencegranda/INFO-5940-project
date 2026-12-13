import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildUi } from "../../scripts/build-ui.ts";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { serveUi, UI_NOT_BUILT } from "../../src/ui/serve.ts";
import { tempStore } from "../library/helpers.ts";

// Sends the path exactly as written. `fetch` would tidy `..` away before the
// request leaves, so it cannot test an escaping path.
function rawGet(
  port: number,
  path: string,
  method = "GET",
): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const sent = request(
      { host: "127.0.0.1", port, path, method },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            type: String(response.headers["content-type"] ?? ""),
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    sent.on("error", reject);
    sent.end();
  });
}

describe("library page serving", () => {
  const extractor: TextExtractor = {
    async read() {
      return { status: "failed", text: "", reason: "not used" };
    },
  };
  let library: { port: number; close(): Promise<void> };
  let cleanup: () => void;

  beforeAll(async () => {
    await buildUi();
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
  }, 60_000);

  afterAll(async () => {
    await library.close();
    cleanup();
  });

  it("serves the page at /", async () => {
    const page = await rawGet(library.port, "/");
    expect(page.status).toBe(200);
    expect(page.type).toBe("text/html; charset=utf-8");
    expect(page.body).toContain('<div id="root"></div>');
    expect(page.body).toContain('src="/ui/main.js"');
  });

  it("serves the built bundle and styles", async () => {
    const script = await rawGet(library.port, "/ui/main.js");
    expect(script.status).toBe(200);
    expect(script.type).toBe("text/javascript; charset=utf-8");
    expect(script.body.length).toBeGreaterThan(1000);
    const styles = await rawGet(library.port, "/ui/styles.css");
    expect(styles.status).toBe(200);
    expect(styles.type).toBe("text/css; charset=utf-8");
    // Shared tokens are bundled into the existing allowlisted stylesheet.
    expect(styles.body).toContain("--radius:");
    expect(styles.body).toContain("--accent:");
    expect(styles.body).not.toMatch(/@import\s+["\']\.\/tokens\.css/);
  });

  it.each([
    "/ui/../store.ts",
    "/ui/../../data/library.sqlite",
    "/ui/%2e%2e/library/store.ts",
    "/ui/..%2f..%2fpackage.json",
    "/ui/serve.ts",
    "/ui/main.tsx",
    "/ui/index.html",
    "/ui/",
    "/ui",
    "/index.html",
    "/package.json",
  ])("returns 404 for %s", async (path) => {
    const answer = await rawGet(library.port, path);
    expect(answer.status).toBe(404);
    expect(answer.body).not.toContain("import ");
    expect(answer.body).not.toContain("SQLite format");
  });

  it("leaves the library routes and other methods alone", async () => {
    const courses = await rawGet(library.port, "/courses");
    expect(courses.status).toBe(200);
    expect(courses.type).toBe("application/json; charset=utf-8");
    const posted = await rawGet(library.port, "/", "POST");
    expect(posted.status).toBe(404);
    expect(posted.body).toBe(JSON.stringify({ found: false }));
  });
});

describe("page not built", () => {
  it("says how to build it instead of serving nothing", async () => {
    const empty = mkdtempSync(join(tmpdir(), "course-copilot-ui-"));
    const server = createServer((req, res) => {
      void serveUi(new URL(req.url ?? "/", "http://127.0.0.1").pathname, res, empty);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const answer = await rawGet(port, "/");
      expect(answer.status).toBe(503);
      expect(answer.body).toBe(UI_NOT_BUILT);
      const unlisted = await rawGet(port, "/ui/other.js");
      expect(unlisted.status).toBe(404);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
