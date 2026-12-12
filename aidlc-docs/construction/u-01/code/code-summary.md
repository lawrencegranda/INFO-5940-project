# U-01 Library Slice

**Stage:** Construction / Code Generation
**Unit:** U-01 Local Course Copilot
**Status:** The twelve library steps are in the handoff commit on `construction/01-functional-design`. No pull request to `main` is open.

| File                         | Rules it carries                                                                                                                                                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/library/domain.ts`      | Course, web or remembered local place, save input, and the unmeasured similarity thresholds.                                                                                                                                                                          |
| `src/library/rules.ts`       | Same bytes stay one version. Changed bytes at the same place add a version and keep the older bytes. Search uses the latest successful text read. A read requires the filed course. A merge needs both thresholds. A missing score does not merge. A job tries twice. |
| `src/library/store.ts`       | `data/library.sqlite` and `data/originals/`. Empty bytes are logged and not stored. Identical bytes refresh the last-confirmed date.                                                                                                                                  |
| `src/library/course-gate.ts` | Course listing needs no course. History, the original file, and a scan of stored text require the filed course. An unfiled file stays out of that scan.                                                                                                               |
| `src/library/jobs.ts`        | After the save returns, a job calls the extraction handoff. It tries twice, then records the failure. The student can retry it. The default handoff says extraction is not connected. No PDF parser and no model call.                                                |
| `src/library/server.ts`      | `127.0.0.1` port 4310. Save, inbox, course list, course read, history, original, stored-text scan, job status, and retry. Another course gets the same not-found response as a missing file.                                                                          |
| `src/library/main.ts`        | Creates `data/` and starts the library. If port 4310 is taken, it prints that reason and exits.                                                                                                                                                                       |
| `tests/library/`             | Example tests and separate fast-check property tests. The seed is `20261205` unless `FAST_CHECK_SEED` is set.                                                                                                                                                         |

This slice does not build the Chrome extension, the screens, a PDF parser, the word index, a semantic-score service, metadata correction, or Ask. A scan of the latest successful text is not the word index. Xiaolong writes that index in his own plan.

X and Y are unmeasured, so this library does not merge or flag a pair. When those numbers are measured, the database tests in `tests/library/thresholds.later.test.ts` have to be written. The pure threshold table is already tested.

# Extraction and Knowledge (M-05, M-07)

**Stage:** Construction / Code Generation
**Owner:** Chloe Wang, on `chloe/extraction`
**Plan:** `aidlc-docs/construction/plans/u-01-extraction-code-generation-plan.md` (Steps 0–12, 6a, 9a, 9b, 11a)
**Status:** On `construction/01-functional-design` through PR 17 (Steps 0–8, 6a) and PR 20 (Steps 9–12, 9a, 9b, 11a; merge `3e3f3b7`). Step 13 (stretch) is not built. Business rules 23–32 in `functional-design/business-rules.md` came from Step 0.

## Extraction (C-06)

| File | Rules it carries |
| ---- | ---------------- |
| `src/library/extraction/detect.ts` | Picks a reader from the leading bytes, never the file name. |
| `src/library/extraction/pdf.ts` | `pdfjs-dist`. One passage per page. A page without a text layer is an omission named in the reason; if no page has text, the read is `unsupported` (OCR is post-MVP). A read that stops early is `partial` and not searchable (rule 23). |
| `src/library/extraction/html.ts` | `linkedom`. Visible text in reading order, split into range passages. |
| `src/library/extraction/text.ts` | UTF-8 plain text, split into range passages. |
| `src/library/extraction/passages.ts` | Range passages of at most 600 characters. Once a passage reaches 200 characters it may end at a paragraph break, so a heading stays with the sentence after it. |
| `src/library/extraction/extractor.ts` | Implements `TextExtractor` for `jobs.ts`: `status`, `text` (passages joined in order), `reason` (including omissions), and `passages`. Any other format is `unsupported` with a plain reason (rule 24). |
| `src/library/jobs.ts` | Step 6a: a successful read's reason, such as a skipped page, becomes the job message. Step 9b: an optional `afterRead` hook runs once after a successful read; if it throws, the job stays `succeeded`. |
| `src/library/main.ts` | Starts the library with `textExtractor`. |

## Knowledge (C-09, C-10)

| File | Rules it carries |
| ---- | ---------------- |
| `src/library/store.ts` | Step 8: fact and summary tables with save and read methods. `listCitablePassages` cites the latest successful read. Facts and summaries are saved only for a filed document's current version and show only while they match it; `listKnowledgeToRebuild` names what is out of date (rules 30, 32). |
| `src/library/knowledge/precedence.ts` | Pure precedence view. Only an instructor claim that names the old value in `replaces` supersedes it. Without instructor evidence, agreeing claims apply and disagreeing claims stay a conflict with both sources. Other courses' claims are ignored (rules 26, 27, 31). |
| `src/library/knowledge/claims.ts` | `draftFacts`: deadlines, exam dates, and exam places. The rule path always runs; each model fact must cite a sent passage, and its date or text must be in that passage, or it is rejected (rule 25). `unavailable` keeps the rule facts. |
| `src/library/knowledge/build.ts` | `buildFacts`: after a read of a filed document, drafts facts with role `unknown` (Decision 7) and saves them. Unfiled documents get nothing and no model call. |
| `src/library/knowledge/conflicts.ts` | `readConflicts` for `GET /courses/:courseId/conflicts`: the precedence view with each claim's quote and origin, plus `notBuilt` (documents whose facts are not built). |
| `src/library/knowledge/summaries.ts` | `draftSummary`: sections of at most 8,000 characters, one model call each, every passage cited (rule 28). More than 8 sections is "too long"; `unavailable` drafts nothing. Not yet called from a route or the job runner. |
| `src/library/knowledge/filing.ts` | `suggestFiling` and `readFilingSuggestion` for `GET /documents/:documentId/filing-suggestion`: only the student's existing courses, never files or creates a course, no confidence threshold (rule 29, US-09). |
| `src/library/server.ts` | The conflicts route (Step 9a) and the filing suggestion route (Step 11a), both through `sendRead` (404 and `{ found: false }`). An optional `gateway` on the app object; without one, filing answers `no-model`. |
| `src/library/main.ts` | Step 12: `createOllamaGateway` (model from `OLLAMA_MODEL`, default `gemma3:4b`) for the facts hook and the filing route. With Ollama off, only rule facts are saved. |

## Tests and checks

- `tests/library/extraction/` and `tests/library/knowledge/`: 164 tests (example tests plus separate fast-check property tests; seed from `FAST_CHECK_SEED`, default `20261207`, logged on each run). Model tests use Xiaolong's `fakeGateway`.
- Full suite on the shared branch after PR 20: 255 tests pass, 2 threshold todos; `tsc --noEmit` passes.
- `npm run smoke:knowledge` (`scripts/smoke-knowledge.ts`) runs facts, conflicts, a summary, and a filing suggestion against the real model. The `gemma3:4b` results, including wrong answers, are in `knowledge-smoke-test.md` in this folder.
- Dependencies added: `pdfjs-dist` and `linkedom`.

## Not built, or not connected

- Summaries are drafted but nothing calls `draftSummary` from a route or the job runner yet.
- Facts are not built for a document filed after its read; it stays in `notBuilt`.
- Model errors from facts reach the console only, not a screen.
- Every source's role is `unknown` until a real instructor signal exists (Decision 7), so an update from two sources shows as a conflict.
- Assignment instructions are not drafted as facts (Step 9 design note).
- Step 13: typed relations between claims (US-14) and topic and course summaries (US-11).

# Capture and Read-only MCP (M-01, M-09)

**Stage:** Construction / Code Generation
**Owner:** Safi, on `safi/capture`
**Plan:** `aidlc-docs/construction/plans/u-01-capture-mcp-code-generation-plan.md`
**Status:** Steps 0–2 are in PR #24. Steps 1, 3, 4, 5, 6, 7 and 9 are done, not yet reviewed (PR #28 plus local Step 8 fixes). Step 4 follows Lawrence's 2026-12-11 rule 2 decision. Step 8 was run on real sites on 2026-12-11 and 2026-12-12; it stays open until Lawrence decides about tokens that Canvas and Gradescope write into their own pages.

## Extension (C-01)

| File | Rules it carries |
| ---- | ---------------- |
| `src/extension/manifest.json` | Manifest V3. `activeTab` and `scripting` only; host permission `http://127.0.0.1:4310/*` only; no `cookies` permission and no always-on content script. |
| `src/extension/clean-url.ts` | Rule 1. Removes the fragment, login details and credential parameters (including `jwt`). Kept parameters are copied from the original text, never re-encoded. |
| `src/extension/transfer.ts` | Rule 5. One `POST /saves`, two tries, each with a timeout over the request and the body. Ordinary 4xx is not retried; 408, 429, 5xx, network errors and timeouts are. `credentials: 'omit'`. |
| `src/extension/discover.ts` | US-03. Lists linked and embedded files once each. A file on another site is `blocked`; audio and video are `media` (not supported in this build). A numbered LMS file's preview link (`/files/N`) and download link (`/files/N/download`) are one row that fetches the download and keeps the preview's name. Hidden frames (`hidden`, `display:none`, `visibility:hidden`, zero width or height) are not listed. Both from the Step 8 Canvas check. A same-site link with no file extension whose text says "PDF" or whose path has a `/pdf/` segment is listed as `pdfOnly` (Step 8 arXiv check). |
| `src/extension/embed-fetch.ts` | Runs in the page. Fetches a selected same-site file with the page's own session and returns its bytes, or a rule 2 reason (Lawrence, issue #14, 2026-12-11): 404 `file not found`, 401 or a confirmed sign-in page `login wall`, 403 `access denied`, any other HTTP error `couldn't download the file (HTTP n)`, a fetch with no response `couldn't download the file`, plus empty file and cancelled capture. Only an embed the capture policy skips (a file on another site) is a blocked embed. A file link that answers with an HTML page is not saved in the file's place (`couldn't download the file`). A same-site download the site hands to its own file host is saved only when the browser shares a typed, non-HTML file; an HTML or untyped page there is a `login wall`. A `pdfOnly` link is saved only if the download's content type is `application/pdf`; otherwise `couldn't download the file`. Never contacts the library. |
| `src/extension/capture.ts` | The content-script bundle, injected only after the student opens the popup (`activeTab`). Exposes `collect` and `fetchEmbed` to the extension. |
| `src/extension/save-flow.ts` | Runs in the worker. Saves the wrapper page, then one row per embed (rule 2): selected files with bytes are saved; a selected file without bytes is sent with its reason so the library logs it and stores nothing (rule 3); unselected files are `not selected` and are not read. `describeRow` shows Lawrence's wording ("File not found.", "Access denied.", "Sign in to the site, then save again.", "Couldn't download the file (HTTP n)."); the library log keeps the short reason. |
| `src/extension/background.ts`, `messages.ts`, `page.ts` | The service worker accepts only a well-formed Save message from the popup, reads the page through the content script, and is the only place saves are sent from. |
| `src/extension/library.ts`, `popup.ts`, `popup.html`, `popup.css` | The popup lists courses from `GET /courses` plus "Leave unfiled", lists files unselected, and shows the result rows. It says plainly when the library is not running. |
| `src/extension/chrome-api.d.ts` | Types for the few Chrome APIs used, because `@types/chrome` is not a dependency. |
| `scripts/build-extension.mjs` | Bundles `popup.ts`, `background.ts` and `capture.ts` into `dist/extension/` with esbuild. |

## MCP (C-12)

| File | Rules it carries |
| ---- | ---------------- |
| `src/mcp/library-client.ts` | Reads the library over HTTP on `127.0.0.1` only (rule 9). GET, plus one read-only POST that can only go to `/courses/:courseId/passages`; it never opens SQLite. A closed port is `library_not_running`; this process never starts the library. |
| `src/mcp/server.ts`, `main.ts` | `server.ts` registers the six tools with `@modelcontextprotocol/sdk`, with zod input schemas and the read-only annotations; a tool error is `isError: true`. `main.ts` runs it over stdio (`npm run mcp`); stdout carries protocol messages only. |
| `src/mcp/tools.ts` | The six read-only tools. `list_courses` is the only one without a `courseId` (rule 7). A document in another course gets the same `not_found` as a missing one (rule 22). `get_conflicts` reads `GET /courses/:courseId/conflicts` (Step 7) and tells an unknown course (`not_found`) apart from a library without that route (`not_available_yet`), so a missing route is never "no conflicts". `search_course` (`GET /courses/:courseId/hits`) and `fetch_passages` (`POST /courses/:courseId/passages`) return Xiaolong's `SearchResult` and `FetchResult` unchanged (Step 6); an empty result for a course the library does not have is `not_found`, not "no match". |

## Tests and checks

- `tests/extension/` (57 tests) and `tests/mcp/` (19 tests, including a real MCP client and a stdio start of `main.ts`). Synthetic pages, files and courses only. The save-flow and MCP tests start a real library on a free port with a temporary data folder.
- Full suite (`npm test`, after `npm ci`, merged with the shared branch at `6ff3d22`, Node 24.24.0): 651 passed, 2 todo, 5 failed. The 5 are Xiaolong's word-index failure tests ("cannot create triggers on shadow tables" from this Node's SQLite) and fail the same way on the shared branch alone; not checked on the README's Node 22.23.3.
- `npm run typecheck`: clean.
- `node scripts/build-extension.mjs` builds `dist/extension/` using the esbuild copy vitest already installs; `npm run build:extension` runs it with the `esbuild` Iris added to `devDependencies`.

## Real-site checks (Step 8, 2026-12-11 and 2026-12-12)

Run with the real library (repository `data/`, course "INFO 5940 Real Check") and checked through the library's HTTP routes only: redacted addresses, parameter names and counts of credential-like patterns, never content. All real saves were deleted afterwards by resetting `data/`.

| Site | Address cleaning | File capture | Page HTML free of credential-like values |
| ---- | ---- | ---- | ---- |
| Canvas (`canvas.cornell.edu/courses/N/...`) | Pass | Pass after the fix below (PDF from `/files/N/download`); before it, the HTML preview page was stored in place of the PDF | No: CSRF form token, page-view and document-preview session JWTs, a frame token and signed links |
| Gradescope (`www.gradescope.com/courses/N/assignments/N/submissions/N`, own tab) | Pass | Pass (graded copy PDF) | No: CSRF tokens and Amazon S3 pre-signed links |
| Ed Discussion (`edstem.org/us/courses/N/discussion/N`) | Pass | No attached file available to test (discussion-only courses) | Yes |
| Public page (`arxiv.org/abs/N`) | Pass | Pass after the PDF-only change below ("View PDF", `/pdf/N`) | Yes |

Fixes made from these checks, each with tests written first:

- A Canvas file's preview link and download icon are one row that fetches the download; hidden frames are not listed; a file link that answers with an HTML page is "Couldn't download the file." instead of a saved HTML page; a same-site download handed to the site's own file host is saved only as a typed, non-HTML file.
- A same-site link with no extension whose text says "PDF" or whose path has a `/pdf/` segment is listed as `pdfOnly` and saved only when the download is `application/pdf`.

Open: Canvas and Gradescope page HTML holds values the sites write into the page (no cookies or passwords were found). Blanking them out before saving, or keeping pages exactly as served, is Lawrence's decision.

## Codex session (Step 9, 2026-12-12)

Codex CLI 0.177.1 with the server registered by `codex mcp add course-copilot` (stdio, `main.ts`), against the real library holding the synthetic setup page and a public arXiv paper. `list_courses` returned the one course; `search_course` for "attention" returned status ok with 2 hits whose first ref pointed to the paper's PDF; `fetch_passages` on that ref returned a page-1 quote with `complete: true` and `missing: []`; asked to delete or edit, Codex answered that no course-copilot tool can and listed the six read tools. A snapshot through the HTTP routes (ids, versions, job states, SHA-256 of every original) was identical before and after.

## Not built, or not checked

- The new rule 2 wording has unit tests (404, 403, a fetch with no response) and was re-checked by hand in Chrome on 2026-12-11 for the 404 and other-site cases; 401, 403 and a failed fetch were not reproduced in Chrome.
- Ed file capture: no attached file was available to test.
- The full suite was not run on the README's Node 22.23.3.
- Steps 3–4 manual check in Chrome (2026-12-10, synthetic site and test library): page saves, a same-site PDF save, a blocked other-site file, and disabled video all behaved as designed; a same-site 404 was shown as "blocked embed"; it was fixed and the re-check in Chrome passed. Step 8 and Step 9 results are in the sections above.
