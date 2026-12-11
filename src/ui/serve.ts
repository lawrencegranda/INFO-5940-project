// Serves the built library page (plan Step 1, Question 2).
//
// Only the files in UI_FILES are served. A request path is looked up in that
// list and never joined onto a folder, so a path such as `/ui/../store.ts`
// cannot reach any other file. Any other path under `/ui/` returns 404.
import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_UI_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "dist",
  "ui",
);

export const UI_FILES: Readonly<Record<string, { file: string; type: string }>> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/ui/main.js": { file: "main.js", type: "text/javascript; charset=utf-8" },
  "/ui/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
};

export const UI_NOT_BUILT =
  "The library page is not built. Run `npm run build:ui`, or start the library with `npm start`.";

// True when the path belongs to the page: `/` or anything under `/ui/`.
export function isUiPath(path: string): boolean {
  return path === "/" || path === "/ui" || path.startsWith("/ui/");
}

// Answers a page request. Returns false when the path is not the page's, so
// the library's own routes handle it.
export async function serveUi(
  path: string,
  response: ServerResponse,
  root: string = DEFAULT_UI_ROOT,
): Promise<boolean> {
  if (!isUiPath(path)) {
    return false;
  }
  const entry = Object.hasOwn(UI_FILES, path) ? UI_FILES[path] : undefined;
  if (!entry) {
    sendText(response, 404, "Not found.");
    return true;
  }
  let body: Buffer;
  try {
    body = await readFile(join(root, entry.file));
  } catch {
    sendText(response, 503, UI_NOT_BUILT);
    return true;
  }
  response.writeHead(200, {
    "content-type": entry.type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(body);
  return true;
}

function sendText(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  response.end(text);
}
