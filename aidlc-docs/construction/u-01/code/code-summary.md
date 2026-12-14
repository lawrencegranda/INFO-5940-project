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

**Correction, 2026-12-13 (pull request 42, keyword-only duplicates):** the X and Y thresholds and the semantic score are gone. `rules.ts` decides by word overlap only (`literalOverlap`): `MERGE_AT = 0.9` merges, `REVIEW_AT = 0.7` flags, anything lower or in another course stays separate. `domain.ts` keeps only `separate`, `merge` and `flag`. `jobs.ts` compares once after each successful read, with no scorer or threshold arguments, and `main.ts` passes none. `gateways/semantic-score.ts`, its smoke script and its tests are deleted, and `tests/library/thresholds.later.test.ts` is replaced by `tests/library/duplicates.test.ts` (real store and job runner, synthetic text: merge, flag, separate, other course, failed read, and pairs built to 0.997, 0.985 and 0.949). The rows above for `domain.ts` and `rules.ts` describe the slice before this correction.

**Flag-only, 2026-12-13 (review on pull request 45):** nothing is merged on word overlap for now. `rules.ts` keeps only `REVIEW_AT = 0.7`: at or above it the pair stays as two searchable documents with a review flag; below it, or in another course, nothing happens. The `merge` decision stays in `domain.ts` but the rule does not return it, so automatic merging can return later together with a split action. `jobs.ts` now builds course facts on the document that holds the version after a comparison (`compareWithinCourse` returns the kept document's id), so a future merge cannot lose the new file's deadlines. `tests/library/duplicates.test.ts` covers Xiaolong's two cases: a short page whose words all appear in a long syllabus, and two homeworks from one template.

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
**Status:** Steps 0–7 are merged through PR #24 and PR #28. Step 4 follows Lawrence's 2026-12-11 rule 2 decision. Step 8 was run on real sites on 2026-12-11 and 2026-12-12, with two capture fixes, and is closed: pages kept as served, per Lawrence on PR #41, Dec 12. Step 9 passed on 2026-12-12. The Step 8 fixes and Steps 8–10 docs are in the Steps 8–10 pull request.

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
| `src/mcp/server.ts`, `main.ts` | `server.ts` registers the read-only tools with `@modelcontextprotocol/sdk`, with zod input schemas and the read-only annotations; a tool error is `isError: true`. `main.ts` runs it over stdio (`npm run mcp`); stdout carries protocol messages only. |
| `src/mcp/tools.ts` | The read-only tools. `list_courses` and `get_deadlines` do not need a `courseId`. `get_deadlines` calls `GET /deadlines` and returns that JSON. `list_course_documents` takes the same optional `courses` list as `get_deadlines` and calls `GET /courses/:courseId/documents` for each course. Omit the list for every course. An empty course is still returned. A document in another course gets the same `not_found` as a missing one (rule 22). `get_conflicts` reads `GET /courses/:courseId/conflicts` (Step 7) and tells an unknown course (`not_found`) apart from a library without that route (`not_available_yet`), so a missing route is never "no conflicts". `search_course` (`GET /courses/:courseId/hits`) and `fetch_passages` (`POST /courses/:courseId/passages`) return Xiaolong's `SearchResult` and `FetchResult` unchanged (Step 6); an empty result for a course the library does not have is `not_found`, not "no match". |

## Tests and checks

- `tests/extension/` (57 tests) and `tests/mcp/` (21 tests after Lawrence's two tools, including a real MCP client and a stdio start of `main.ts`). Synthetic pages, files and courses only. The save-flow and MCP tests start a real library on a free port with a temporary data folder.
- Full suite (`npm test`, merged with the shared branch at `32301a1`, Node 24.24.0): 735 passed, 2 todo, 5 failed. The 5 are Xiaolong's word-index failure tests ("cannot create triggers on shadow tables" from this Node's SQLite) and fail the same way on the shared branch alone; not checked on the README's Node 22.23.3.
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

Decided: pages kept as served, per Lawrence on PR #41, Dec 12. Saved Canvas and Gradescope pages hold short-lived values the sites write into the page (CSRF tokens, session tokens, signed links); no cookies or passwords were found. They are not blanked out.

## Codex session (Step 9, 2026-12-12)

Codex CLI 0.177.1 with the server registered by `codex mcp add course-copilot` (stdio, `main.ts`), against the real library holding the synthetic setup page and a public arXiv paper. `list_courses` returned the one course; `search_course` for "attention" returned status ok with 2 hits whose first ref pointed to the paper's PDF; `fetch_passages` on that ref returned a page-1 quote with `complete: true` and `missing: []`; asked to delete or edit, Codex answered that no course-copilot tool can and listed the six read tools of that build (before Lawrence added `get_deadlines` and `list_course_documents`). A snapshot through the HTTP routes (ids, versions, job states, SHA-256 of every original) was identical before and after.

## Not built, or not checked

- The new rule 2 wording has unit tests (404, 403, a fetch with no response) and was re-checked by hand in Chrome on 2026-12-11 for the 404 and other-site cases; 401, 403 and a failed fetch were not reproduced in Chrome.
- Ed file capture: no attached file was available to test.
- The full suite was not run on the README's Node 22.23.3.
- Steps 3–4 manual check in Chrome (2026-12-10, synthetic site and test library): page saves, a same-site PDF save, a blocked other-site file, and disabled video all behaved as designed; a same-site 404 was shown as "blocked embed"; it was fixed and the re-check in Chrome passed. Step 8 and Step 9 results are in the sections above.
# Library UI (M-02)

**Stage:** Construction / Code Generation
**Owner:** Iris Li, on `iris/library-screens`
**Plan:** `aidlc-docs/construction/plans/u-01-library-screens-code-generation-plan.md` (Steps 0–11, 7a)
**Status:** Steps 0–11 and 7a are built. Steps 1–7a were merged into `construction/01-functional-design` with PR 26. Steps 8–11 are on `iris/library-screens` for PR 27 and wait for Lawrence's review. Step 10 (the Ask screen) uses Lawrence's Ask route from PR 25. Screen rules 1–22 are in `functional-design/frontend-components.md`; the course page design and its reasons are in `functional-design/course-page-journey.md`.

After `npm start`, the page is at `http://127.0.0.1:4310/`. `npm start` builds it into `dist/ui/` first.

## Page (C-02)

| File | Rules it carries |
| ---- | ---------------- |
| `scripts/build-ui.ts` | Bundles `src/ui/main.tsx` with esbuild into `dist/ui/` and copies `index.html` and `styles.css`. |
| `src/ui/serve.ts` | Serves only `/`, `/ui/main.js` and `/ui/styles.css` from a fixed list. No request path is joined onto a folder, so `/ui/../store.ts` and its encoded forms return 404. |
| `src/ui/api.ts` | One function per library route. Ids are percent-encoded, so a slash or space stays one path segment. Results are `ok`, `not-found`, `conflict` (a stale metadata edit) or `error` with the library's message. Types come from the library with `import type`. Step 10 adds `ask` (`POST /courses/:courseId/ask`) and `readPassages` (`POST /courses/:courseId/passages`). |
| `src/ui/view.ts` | Pure wording and rules: job labels (rule 2), saved dates (rule 3), new course ids (never empty, `.`, `..`, taken, or holding a control character), originals (rule 8), tags, search words in any script, item names (rule 19), week tabs and days (rule 17), "written in", quote excerpts, and course colours (rule 16). For Ask: elapsed time in words, a passage's page or "Passage", passages grouped by file, and a long quote's first part. |
| `src/ui/App.tsx` | The shared frame (rule 14): navigation panel with Import, Inbox, Courses and Ask, the student's courses with their colours, and the theme switch. On a phone it is a top bar of one height. It holds the Ask state (`useAsk`) above every screen, so a waiting question keeps going while the student is elsewhere. |
| `src/ui/theme.ts`, `src/ui/index.html` | Auto / Light / Dark, kept in local storage and applied by an inline script before the page draws (rule 15). |
| `src/ui/course-colours.ts`, `src/ui/storage.ts` | Each course keeps its colour in local storage; a new course gets the least-used one (rule 16). |
| `src/ui/import-memory.ts`, `src/ui/import-queue.ts` | Import: a picked file is remembered by its handle in IndexedDB, so picking it again adds a version (business rule 8). The queue sends files a few at a time, keeps going between screens, can stop, and tries again only what was not saved. |
| `src/ui/screens/Import.tsx` | Add to a course, a new course or the inbox; drop files or folders; results with filters, groups and paging for large imports (rules 1, 13, 20). |
| `src/ui/screens/Inbox.tsx` | Three groups, one details panel, Up and Down, and the course chooser with the model's filing suggestion; nothing is filed without "Add to <course>" (rules 10, 12). |
| `src/ui/screens/Course.tsx` | Courses home, one course, the check page for each item, and the files page. Coming up by week from the conflicts route; files whose dates differ are listed first and no date is picked (rules 17, 18). Files search runs over names and, through `/hits`, read text; an unreadable index is said in words (rules 11, 22). |
| `src/ui/screens/Document.tsx` | The saved file page: the original (HTML in a sandboxed frame with scripts off), "Open on <site>", Download, notices with a disabled Split button, and a side panel with details, dates in the file, saved copies and text status (rules 5, 8, 9, 22). |
| `src/ui/screens/Metadata.tsx` | Step 8: a file's title, course, folder, tags and the student's note. Every save sends every field with the loaded revision; a 409 reloads the newer details into the form and says so; moving to the inbox clears the folder (rule 4). |
| `src/ui/ask-state.ts` | Step 9: per-course Ask draft, waiting question, answer and error. An answer lands only on its course's waiting question with the same request id (rule 6). |
| `src/ui/screens/Ask.tsx` | Step 10 (US-26; rules 6, 7, 18, 21, 23): one question and one result, not a chat, at `#/ask/<courseId>`. One question box holds the course dropdown, the question and Ask. While it is empty it types example questions made only from the course's own assignments and exams (`askExamples`), and Tab fills one in; Enter asks and Shift+Enter is a new line. The result is grouped: a "dates differ" line linking to the check page when the course's files give different dates, one card with the question asked and the answer (or retrieval-only, no-evidence, search-unavailable, or error, which puts the question back in the box with no Retry), then one list of sources with a row per file: the quoted words (from `/passages`), the page or "Passage", the file's name and saved date (from the course's file list), and "Open your saved copy", which opens the saved file page. No inline [1] markers. Waiting shows the question, three fading dots, that it can take a minute, and the elapsed time. Other courses with a question are named as Waiting or Answered. |

## Library changes (reviewed by Lawrence)

| File | Change |
| ---- | ------ |
| `src/library/store.ts` | `kind` on `jobs` (with `ALTER TABLE` for older databases); inbox and document reads carry the latest job of each kind and the document's places. |
| `src/library/course-gate.ts` | `listCourseDocuments` through the course gate. |
| `src/library/server.ts` | One `serveUi` call; `GET /courses/:courseId/documents`; Step 7a's `GET /courses/:courseId/hits` and `POST /courses/:courseId/passages`, returning `SearchResult` and `FetchResult` unchanged. `/search` is unchanged. |
| `package.json`, `tsconfig.json` | React, esbuild, happy-dom and Testing Library; the JSX line. |

## Tests and checks

- `tests/ui/`: example tests with happy-dom and a stubbed API, the API client against a real library on a free port, the Ask screen against a real library with the Ask route and the fake gateway (`ask.example.test.tsx`; `ask-library.ts` starts that library in its own Node process, because happy-dom cannot load `node:sqlite`), and fast-check property tests (`view.property.test.ts`, `ask-state.property.test.ts`; seed from `FAST_CHECK_SEED`, default `20261205`, logged on each run). `tests/library/` adds `job-kinds`, `course-documents` and `search-routes` example tests.
- Full suite on `iris/library-screens` after Step 10 and its design revision: 615 tests pass, 2 threshold todos; `tsc --noEmit` passes.
- A demo library run from a scratch folder on port 4310 (never the team's `data/`) was measured at 1440 px light and 375 px dark: one 10px radius, type sizes 14/16/18/24, weights 400 and 600, no control under 44px, no sideways scroll, lowest text contrast 5.28:1 in light and 6.85:1 in dark. Step 10 was measured the same way in the retrieval-only, no-evidence, waiting, error and answer states, with no text under 4.5:1, and again in the waiting and answer states after the grouped redesign. `gemma3:4b` is not installed on the test laptop, so the answer and waiting states were seen with `qwen3:8b` (a written answer with two cited files, in under 30 seconds) and `qwen3.5:2b` (its output was rejected by the gateway, so the page showed "Ask couldn't finish").

## Not built, or not connected

- Ask, open questions for Lawrence: inline citation markers would need per-sentence passage ids from the model and a route check; `AskResult` has no status for cited passages that belong to a known date conflict, so the page links to the check page instead; and each answer needs two more requests (`/passages` for the quoted words, the course's file list for names), which the route could return itself.
- "Open your saved copy" opens the saved file page at its top, not at the cited page or passage; that would change rule 22.
- Ask uses the course's keyword search. If no file matches every word, a ranked partial match can find "Assignment 2 is due December 16" for "When is Assignment 2 due?" or "When's Assignment 2 due?" A partial match can still point to a different assignment, so check the quoted passage.
- The Split button on a same-document notice stays disabled until a split route exists (rule 9).
- Name search on the files page matches part of a word in any script ("期中" finds "期中复习.txt"). Text search through `/hits` is the library's word index, which reads a run of Chinese or Japanese characters with no spaces as one word, so "期中" does not find "期中复习在周四" in a file's text. That is for the index (Xiaolong's), not the page.
- Course colours and the theme are kept per browser, not in the library.
- Exam places appear only when facts come from the model; the rule path does not find them.


## Ask symmetric course picker follow-up (PR #38)

- `src/ui/screens/Ask.tsx`: canonical scope parsing/key helpers, symmetric picker, explicit missing-course recovery, and per-scope state continuity; no primary-course UI.
- `src/ui/App.tsx`: scope changes no longer reset page scroll or heading focus.
- `src/ui/styles.css`: bounded scrollable popover, existing theme tokens and compact mobile toolbar.
- `tests/ui/ask.example.test.tsx`, `tests/ui/ask-library.ts`: expanded real-library fixture and regression coverage. `tests/ui/ask-scope.property.test.ts`: seed-logged round-trip and set invariants.
- Isolated extracted scope checks: 255 subsets / 2,040 toggles pass; isolated Chromium preview at desktop light/dark and mobile dark/touch passes interaction and layout assertions. Full repository typecheck, Vitest/fast-check, integrated UI and live local answer not run (DNS blocked checkout). See the [plan](../../plans/u-01-ask-course-picker-code-generation-plan.md) for precise limitations. PR remains draft pending verification and review.


## Consolidated UI follow-up (PR #38, includes #40)

- `src/ui/styles.css`: desktop rail-height correction; preserve narrow stacked and single-column layout. `src/ui/tokens.css`: extracted original theme tokens shared by popup and library. `scripts/build-ui.ts`: bundle shared CSS import into existing allowlisted stylesheet. `scripts/build-extension.mjs`: copy shared tokens locally.
- `src/extension/popup.html`, `popup.css`, `popup.ts`: consistent compact light/dark presentation, scrollable lists, accessible native controls, distinct outcomes, busy lock and truthful save summary. No backend, capture/download or manifest change.
- `tests/extension/popup.test.ts`: mocked Chrome/library DOM regressions covering startup, selection, long/many files, save-state/error and retry. `tests/ui/serve.example.test.ts`: check the bundled stylesheet retains tokens.
- Hash-verified isolated popup browser fixture passed 18 layout combinations and interaction/startup-error assertions; prior #38 and #40 isolated checks retained. Full repository typecheck, Vitest/fast-check, both builds and real extension/React/local-model checks pending (DNS prevented checkout). See capture/MCP plan for precise evidence.
- #40 integrated by merge commit, closed as superseded. #38 remains stacked on #32; Iris assigned and requested for review and handoff. No merge to Construction or stage advancement.

## PR #38 review fixes (Iris, 2026-12-13)

- `src/extension/popup.css`, `popup.html`, `popup.ts`: fixed 384 px width that does not depend on the viewport (the popup had opened about 125 px wide); only the file list scrolls; results scroll into view and their heading takes focus after a save; partial failures use the problem colour; long file names break inside rows; options built with `document.createElement`.
- `src/ui/screens/Ask.tsx`, `src/ui/styles.css`: picker rows show code and title; the last course is `aria-disabled` and focusable; popover up to 480 px and closes on focus outside; "Also asked" collapses at three or more.
- `tests/extension/popup.test.ts` now loads under happy-dom and adds sizing, scrolling and focus regressions; `tests/ui/ask.example.test.tsx` covers the picker and "Also asked" changes.
- Integrated: typecheck, 755 tests, `build:ui` and `build:extension` pass; live library checked at desktop and phone widths in both themes with `qwen3:8b`. The real unpacked extension and LMS capture remain for Iris and Safi.
- Plain popup (2026-12-13): page title in the header; only downloadable files offered, with type tags; media and other-site items folded into one "can't be saved" line; Save label counts files; results only for chosen items; plain status; "Open in the library" link. Presentation only; capture logic unchanged.
- Step 12 UI polish (Iris, 2026-12-13): `ImportHistory.tsx` ("Imported before"); `view.ts` gains `plainReason`, `importedBefore`, readable `placeName` and year-less `dayLabel` for this year; `Ask.tsx` gains `withCourseNames`; one "Inbox (choose a course later)" wording; text viewer fits short files. Tests: `import-history.example.test.tsx`, new view examples and a property; 765 tests pass. No library change. Removing files still needs a library route (Lawrence).


## Remove, saved-before and capture follow-ups (Iris, 2026-12-13)

Plan: `aidlc-docs/construction/plans/u-01-remove-and-capture-followups-code-generation-plan.md`, approved by Iris. Branch stacked on PR #38. Lawrence reviews the library part; Safi reviews the capture part. Business rules 37–40; screen rule 28.

- `src/library/store.ts`, `server.ts`: `removeDocument` and `POST /documents/:documentId/remove` delete one document's places, versions, text reads, passages, word-index rows, facts, summaries, knowledge builds, jobs and notices in one transaction; an original is deleted only when no remaining version uses its bytes (`versions.byte_hash` is UNIQUE, so two documents never share one). A read that finishes after removal records nothing. Documents carry `copies`. `findWebPlace` and `GET /places?address=` answer `{ documentId, courseId, lastConfirmed, copies }` or 404.
- `src/library/domain.ts`: `SaveResult.copy` is `"new" | "new-copy" | "same-copy"` (additive); `SavedPlace`.
- `src/ui/screens/Remove.tsx` (new), `Inbox.tsx`, `Metadata.tsx`, `Document.tsx`, `Course.tsx`, `src/ui/leave-note.ts` (new), `api.ts`, `styles.css`: the "Remove from library" action and its question, and "Removed “name”." on the page the student lands on. `.button-danger` is the one use of `--problem` on a control.
- `src/extension/transfer.ts`, `save-flow.ts`, `library.ts`, `popup.ts`, `popup.html`, `popup.css`: rows "Saved", "Saved a new copy", "Already saved, nothing changed"; "You saved this page on …" from `GET /places`; type tag from the address (from the label only on `/download`).
- `src/extension/discover.ts`: frames, embeds and objects the student cannot see are not listed (never by name); one row per Canvas file, by its download address, without "Download ".
- `src/extension/scrub.ts` (new), `capture.ts`, `embed-fetch.ts`, `clean-url.ts`: the sent page, and a ticked UTF-8 web page file, lose credential parameters (now with `blob`) in `src`/`href`/`data`/`action`/`srcset`/`poster`/`formaction`, inline script bodies, and JWTs in other attributes. `src/ui/view.ts`: "Show which" lists addresses without their query.
- Tests: `tests/library/remove.example.test.ts`, `remove.property.test.ts` (PBT-03, seed 20261213), `saved-before.example.test.ts`; `tests/ui/remove.example.test.tsx`, `remove-route.example.test.ts`; `tests/extension/scrub.test.ts` (property, seed 20261213), and additions to `discover`, `popup`, `transfer`, `save-flow` and `clean-url` tests.
- Checks: typecheck, 801 tests (1 file skipped, 2 todo, as before), `build:ui` and `build:extension` pass. Real library checked at 1440 px light and 375 px dark. The wrong Canvas "PDF" test save was removed with the new button. The unpacked extension on an ordinary page and on Canvas is for Iris to try.

## Ask buddy: Mochi (Iris, 2026-12-13)

Plan: `aidlc-docs/construction/plans/u-01-ask-buddy-code-generation-plan.md`, approved by Iris. Design: `functional-design/ask-buddy.md`; screen rule 29. Branch stacked on PR #32 (PR #47). No backend, route, result-type or reducer change; no new dependency.

- `src/ui/mochi.tsx` (new): the mockup's sprites as data and a `Mochi` component (`waiting`, `running`, `holding`, `napping`; `data-testid="ask-buddy"`, `data-pose`), plus `buddyPose`, `waitingLines`, `upcomingLine`, `useRotatingLine`, `useFirstShowing` and `forgetHops` (tests).
- `src/ui/screens/Ask.tsx`: `Waiting` shows Mochi instead of the clock and adds the rotating line (`ask-buddy-line`); `Result` shows Mochi holding the answer and napping in the model-off card. The model-off sentence now starts "Mochi is napping."; the waiting card's second sentence moved into the rotating line.
- `src/ui/styles.css`, `src/ui/tokens.css`: the `mochi-` keyframes inside `prefers-reduced-motion: no-preference`, the buddy column, and `--mochi-ink`.
- Tests: `tests/ui/mochi.example.test.tsx` (new, 10) and three Mochi cases in `tests/ui/ask.example.test.tsx`; the existing 15 Ask tests pass unchanged.
