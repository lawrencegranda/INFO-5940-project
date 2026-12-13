# U-01 Capture and Read-only MCP Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Owner:** Safi (M-01 Capture, M-09 MCP; C-01, C-12)
**Status:** Approved by Lawrence on issue #14. Steps 0 and 2 complete. Step 1 package wiring awaits Iris’s dependency merge.
**Record note:** A first draft of this file was committed at `dc9f3f5` through the GitHub web upload, outside the AI-DLC workflow. This version replaces it through the workflow, and `audit.md` records both.
**Branch:** `safi/capture`, started from `construction/01-functional-design` at `7d470b1` (after pull request 17). Not from `main`, and not from `lawrence/metadata-ask`.

This plan builds the Chrome extension that saves the page the student is viewing (and the embedded files they pick), and the read-only MCP process that lets Codex CLI list courses, search, and fetch saved evidence. Both are clients of Lawrence's library on `127.0.0.1:4310`. Neither opens the database. This plan does not change the save, version, course-gate, extraction, index, or screen rules.

## What this plan starts from

| Source | What it gives this plan |
| --- | --- |
| `construction/01-functional-design` at `7d470b1` | `POST /saves` takes `{ place, bytesBase64, course, failureReason }`, where `place` is `{ kind: "web", address }`. It returns `201` when stored and `200` when nothing was stored. `GET /courses`, `GET /courses/:courseId/documents/:documentId`, `.../history`, and `.../original?version=` are course-gated reads. |
| `infrastructure-design.md`, capture boundary and placement | Chrome Manifest V3. A save starts from the student's click. The extension sends page HTML or the bytes of a same-site file it may download. It never sends cookies, tokens, or passwords. The coding-assistant connection is a separate stdio process that can read and cannot save or change files. Port 4310 is built in. |
| `frontend-components.md`, extension save status | The wrapper and each embed are separate rows. A missing embed shows the browser's reason. A transfer tries twice, and the failure shows after both tries fail. No extraction progress in the extension. |
| `business-rules.md` rules 1–5 and 19–22 | The extension cleans the address and the library does not clean it again. Missing-embed reasons are: blocked embed, login wall, empty file, cancelled capture, not selected. Two tries. Course listing is the only unscoped read, and a reference into another course returns nothing. |
| `components.md`, C-01 and C-12 | C-01 submits only through the library API. C-12 exposes six read tools: `list_courses` (unscoped), and `search_course`, `fetch_document`, `fetch_passages`, `get_document_history`, `get_conflicts` (all need `courseId`). |
| Issue 14, Lawrence's comment on 2026-12-07 | Search and fetch go through `GET /courses/:courseId/hits?q=&limit=` (`SearchResult`) and `POST /courses/:courseId/passages` with `{ refs }` (`FetchResult`). Iris adds those routes after Xiaolong exports `searchCourse` and `fetchPassages`. The old `/search` route stays the whole-document list. |
| Xiaolong's plan, section 4.2 | `EvidenceRef`, `SearchHit`, `SearchResult`, `FetchedPassage`, and `FetchResult`. At most 50 hits, 320-code-point previews, at most 50 refs per fetch, quotes capped at 8,000 code points with `complete: false` when shortened. `mode` is `"keyword"`. |
| The prototype (`safi/prototype-improvements`) | Reference only, not copied. Its extension used `activeTab`, `scripting`, and `storage`, with host permission for `127.0.0.1:4310` only. Its MCP server used `@modelcontextprotocol/sdk` over stdio with `zod` input schemas and read-only tool annotations. |

## Decisions to confirm

Each row is a question in `u-01-capture-mcp-questions.md`, with Safi's answer.

| Question | Proposed answer |
| --- | --- |
| 1. How does the MCP process read the library? (A) | Through the library's HTTP routes on `127.0.0.1:4310`, not by opening SQLite. This keeps the course gate in one place and makes the process read-only by construction: it only sends `GET` requests and the one read-only `POST /courses/:courseId/passages`. For review: `components.md` C-12 describes the adapter as composed from store read ports. This plan follows Lawrence's 2026-12-07 note on issue 14 instead, and asks the team to confirm. |
| 2. Where does the extension pick the course? (A) | The popup lists courses from `GET /courses` and offers "Leave unfiled". The chosen course goes in the save body. Unfiled saves go to Iris's inbox (rule 21). |
| 3. Embedded files (A) | The popup lists linked or embedded PDFs and files found on the page, all unselected by default (US-03). Each selected file is fetched with the browser's own session in the page context and sent as its own save, so each gets its own row and result. A file the browser will not expose gets a row with the browser's reason and no bytes. |
| 4. `get_conflicts` (B) | The tool is registered with the other five, so the MCP keeps its six tools. Until Chloe's precedence view has an HTTP route, it returns the error `not_available_yet` with "Not available yet", the same pattern as Iris's disabled Split button. It never returns an empty list, which would look like "no conflicts". I will ask Lawrence and Chloe for the route. |
| 5. Extension language (B) | TypeScript under `src/extension/`, bundled with esbuild into `dist/extension/`, which is loaded unpacked in Chrome. This matches the library and Iris's screens. The library page link Iris sends after her Step 7 is added when it exists. |
| 6. New dependencies (A) | `@modelcontextprotocol/sdk` and `zod` for the MCP process. The extension build uses `esbuild`, which Iris also adds; whichever branch merges second keeps one entry. I will say so in the group chat before touching `package.json`, and regenerate the lockfile with npm after updating from the shared branch. |
| 7. Library not running (A) | The MCP process does not start the library. It returns "library is not running" and never writes `data/`. |

## Where the code goes

| Path | Purpose |
| --- | --- |
| `src/extension/manifest.json` | Manifest V3, copied into `dist/extension/` by the build. Permissions: `activeTab`, `scripting`. Host permission: `http://127.0.0.1:4310/*` only. No `cookies` permission. |
| `src/extension/popup.html`, `popup.css`, `popup.ts` | Save button, course picker, embedded-file list with checkboxes, and the result rows. |
| `src/extension/capture.ts` | Runs in the page on the student's click. Returns the page HTML and the list of embedded or linked files. Fetches only the files the student selected. |
| `src/extension/clean-url.ts` | Pure function. Removes the `#fragment`, login tokens, and session query parameters. Keeps a parameter that identifies the file. |
| `src/extension/transfer.ts` | Sends one save to `POST /saves`. Tries twice, then reports the failure. Reads the `stored` result to show "Saved" or "Nothing stored". |
| `src/extension/README.md` | How to build the extension and load `dist/extension/` unpacked in Chrome. |
| `scripts/build-extension.mjs` | esbuild script that bundles the extension into `dist/extension/`. `npm run build:extension` runs it. `dist/` stays gitignored. |
| `src/mcp/library-client.ts` | Small HTTP client for `127.0.0.1:4310`. Only `GET` and the passages `POST`. Returns "library not running" when the port is closed. |
| `src/mcp/tools.ts` | Tool definitions, `zod` input schemas, result limits, and error mapping. All tools are marked read-only. |
| `src/mcp/main.ts` | Starts the stdio server. |
| `src/mcp/README.md` | Codex CLI setup (`codex mcp add`) and a sample search-then-fetch session. |
| `tests/extension/` | Example and property tests for `clean-url.ts` and `transfer.ts` (fake `fetch`). |
| `tests/mcp/` | Tool tests against a library started on a free port with a temporary `data/` folder. |

Added during Steps 3–4 (not in the table above, from Lawrence's 2026-12-09 correction that only the worker or popup may call the library): `src/extension/background.ts` (service worker), `messages.ts`, `page.ts`, `library.ts`, `discover.ts`, `embed-fetch.ts`, `save-flow.ts`, and `chrome-api.d.ts` (types for the Chrome calls used, since `@types/chrome` is not a dependency).

I do not edit `src/library/`. If a tool needs a route that is not there, I ask the route's owner in the group chat.

## Stories this plan covers

| Story | What this plan builds |
| --- | --- |
| US-01 Save the page I am viewing | The extension saves the current page only when the student clicks Save, with the cleaned address and the course they chose. No automatic saving and no login. |
| US-03 Choose embedded resources | Discovered files are listed and unselected. Only selected files are fetched. A file that fails keeps its row and reason. Media is listed as not supported in this build. |
| US-22 Read-only Codex MCP | All six tools over stdio: `list_courses`, `search_course`, `fetch_document`, `fetch_passages`, `get_document_history`, and `get_conflicts` ("Not available yet" until its route exists). No write tool. |
| US-20, US-21 (MCP side) | The tools return Xiaolong's `SearchResult` and `FetchResult` unchanged. The search and fetch logic is his. |
| US-23 (capture side) | The extension shows a transfer failure after two tries, and shows "Nothing stored" when the library stored nothing. |

## Rules this plan follows

1. A save starts only from the student's click (US-01).
2. The extension never reads or sends cookies, tokens, passwords, or credential headers. The manifest has no `cookies` permission.
3. The extension cleans the address before sending (rule 1). The library does not clean it again.
4. Each embed is its own row. An embed with no bytes shows one of the reasons in rule 2. The wrapper can still be saved.
5. A transfer tries twice (rule 5). The extension shows no extraction, search, or summary progress.
6. The MCP process cannot save, edit, move, file, retry, or delete anything. It has no tool that sends a write route.
7. Every tool except `list_courses` needs a `courseId`. A document from another course returns the same "not found" as a missing one (rule 22).
8. Tool results keep the library's limits: at most 50 hits, at most 50 refs per fetch, and `complete: false` passed through unchanged.
9. The process talks only to `127.0.0.1`. There is no hosted MCP.

## Steps

Each step is marked [x] in the same session it is finished. Steps run in order inside each part.

**Part A: does not wait for anyone**

- [x] **Step 0.** Log this plan's approval in `aidlc-docs/audit.md` on `safi/capture`.
- [x] **Step 1.** The esbuild script and `npm run build:extension`, then `clean-url.ts` with example tests (Canvas, Gradescope, and Ed addresses with tokens, fragments, and session parameters) and a property test: cleaning twice gives the same address, and no known token parameter survives. Build script and URL cleaner implemented. The npm script was deferred until Iris’s merge; `npm run build:extension` added on 2026-12-11.
- [x] **Step 2.** `transfer.ts` with tests: success on the first try, success on the second try, failure after two tries, and `200` with nothing stored.
- [x] **Step 3.** `manifest.json`, the popup, and `capture.ts`: Save button, course picker from `GET /courses`, and the page save. Manual check on an ordinary web page with the library running. Code and tests written on 2026-12-10, following Lawrence's 2026-12-09 correction: the page is read by the content script, and only the background worker (`background.ts`) and the popup call the library. Manual check in Chrome on 2026-12-10 by Safi (synthetic site, test library): page saves and the course picker worked. Re-checked in Chrome the same evening after the 404 fix: passed. A leftover "Loading…" status line was then replaced with a ready message (text only; covered by the build and typecheck, not re-checked in Chrome).
- [x] **Step 4.** Embedded-file discovery and selection (US-03), with one row per file and the browser's reason for a file that cannot be read. Code and tests written on 2026-12-10 (`discover.ts`, `embed-fetch.ts`, `save-flow.ts`). The 2026-12-10 manual check found one defect: a same-site 404 file showed "blocked embed". Fixed the same day (same-site HTTP errors now show `not found (HTTP 404)` / `site error (HTTP n)`; only another site's file is a blocked embed). This extends rule 2's reason list, to raise on issue #14. Re-checked in Chrome on 2026-12-10: the missing same-site file shows "Not saved: not found (HTTP 404)", the other-site file "Not saved: blocked embed", the video is disabled as not supported, and the test library logged the same reasons and stored only the page and the PDF. On 2026-12-11 Lawrence answered on issue #14: 404 shows "File not found.", 401 or a confirmed sign-in page asks the student to sign in, 403 shows "Access denied.", other HTTP errors show "Couldn't download the file" with the status code, and a fetch with no usable response shows "Couldn't download the file." Blocked embed stays for embeds the capture policy skips. Done the same day in `embed-fetch.ts` and `save-flow.ts`, with tests for a 404, a 403 and a failed fetch with no response; rule 2 in `business-rules.md` updated. Re-checked in Chrome on 2026-12-11 by Safi (synthetic site, test library, all files ticked, course Synthetic 101): This page Saved; Synthetic syllabus Saved; Missing handout "Not saved: File not found."; Handout on another site "Not saved: Blocked embed (a file on another site is not downloaded)."; Lecture video Not supported.
- [x] **Step 5.** `library-client.ts` and the MCP server with `list_courses`, `fetch_document`, and `get_document_history`. Tests start a library on a free port, save a document into a course, and check: the course list, the document read, the history, a foreign-course reference returning not found, `get_conflicts` returning `not_available_yet`, and that the tool list has exactly the six read tools and no write tool. `get_conflicts` is registered in this step. On 2026-12-10, `library-client.ts` and the six handlers in `tools.ts` were written and pass these tests against a real library. On 2026-12-11, after Iris's merge, `@modelcontextprotocol/sdk` (^1.32.2) and `zod` (^4.6.7) were added, with `server.ts` (registration, zod schemas, read-only annotations) and `main.ts` (stdio, `npm run mcp`). Tests use a real MCP client and start `main.ts` over stdio.

**Part B: waits for Xiaolong's `searchCourse` and `fetchPassages` and Iris's `/hits` and `/passages` routes**

- [x] **Step 6.** `search_course` (calls `GET /courses/:courseId/hits`) and `fetch_passages` (calls `POST /courses/:courseId/passages`). Tests: a hit's `ref` fetches the same passage, an empty result is "no match", `index_unavailable` is reported as such, and a shortened quote stays `complete: false`. Done on 2026-12-11 against the routes merged in PR #26 (`451881b`). Both return the library's result unchanged. An empty result for a course the library does not have is `not_found`. The library client can POST only to the passages route. Registration with the SDK comes with Step 5's `main.ts`.

**Part C: waits for a conflicts route**

- [x] **Step 7.** Connect `get_conflicts` to Chloe's precedence route once it exists, replacing `not_available_yet`. Done on 2026-12-10 against `GET /courses/:courseId/conflicts` on the shared branch. An unknown course is `not_found`; a library without the route is `not_available_yet`, never an empty list. Registration with the SDK comes with Step 5's `main.ts`.

**Part D: end-to-end evidence**

- [x] **Step 8.** Real saves on Canvas, Gradescope, Ed, and one ordinary page, with the saved record checked for absent cookies and tokens (US-01 evidence). In progress on 2026-12-11 with the real library (repo `data/`, course "INFO 5940 Real Check"), checked through the library's HTTP routes only. **Canvas** (`https://canvas.cornell.edu/courses/N/assignments/N`): address cleaning pass (no fragment, token, session, auth or signature parameter; file links kept only `wrap`); page saved; **PDF capture fail**: both ticked files stored Canvas's HTML preview page (`/files/N?wrap=1`), not the PDF; **no-tokens check fail**: the stored page HTML contains session-scoped values Canvas writes into the page (a page-view JWT, a document-preview session JWT with user id and expiry, a frame token, and a signed URL). No cookies, passwords or CSRF tokens. Known issues: each file is listed twice (preview link and download icon, two different URLs for one file), and Canvas's hidden `post_message_forwarding` frame is listed as a blocked embed. A second Canvas save (syllabus page, `https://canvas.cornell.edu/courses/N/assignments/syllabus`) gave the same result: address pass, the PDF stored as Canvas's HTML preview page, and the page HTML holding a form CSRF token value besides the other page-embedded tokens. Fix approved by Safi and made on 2026-12-11 (`discover.ts`, `embed-fetch.ts`, 7 new or changed tests): one row per Canvas file that fetches `/files/N/download`, hidden frames not listed, and an HTML answer to a file link not saved as the file. The page-embedded tokens are a design question for Lawrence and are not changed. Canvas saved again after the fix on 2026-12-12 (`https://canvas.cornell.edu/courses/N`): the file list showed the syllabus PDF once, and it was stored from `/courses/N/files/N/download?location&download_frd` as a real PDF with no credential-like values: **Canvas file capture pass, address cleaning pass.** The page HTML still holds Canvas's page-embedded tokens: **page no-tokens check open**, waiting on Lawrence. **Gradescope** (2026-12-12, opened in its own tab; inside Canvas it is a frame from another site): page `https://www.gradescope.com/courses/N/assignments/N/submissions/N` saved, and the graded copy stored from `.../submissions/N.pdf` as a real PDF with no credential-like values: **file capture pass, address cleaning pass.** The page HTML holds CSRF tokens and Amazon S3 pre-signed links: **page no-tokens check open.** **Ed** (2026-12-12): page `https://edstem.org/us/courses/N/discussion/N` saved with no credential-like values: **address cleaning pass, page no-tokens check pass.** The post had only an inline image (images are not listed), so no Ed file was captured; Ed file capture: no attached file available to test (Safi's Ed courses are discussion only). **Ordinary page** (2026-12-12, public arXiv abstract page `https://arxiv.org/abs/N`): page saved with no credential-like values: **address cleaning pass, page no-tokens check pass.** Its "View PDF" link (`/pdf/N`, no extension) is not listed by `discover.ts`: **file capture not verified, known detection gap.** Fix approved by Safi on 2026-12-12: such links are listed as PDF-only and saved only if the download is `application/pdf` (tests first). Retried on 2026-12-12: "View PDF" listed and saved from `https://arxiv.org/pdf/N` as a real PDF (about 2.1 MB, starts with `%PDF`), text read succeeded: **arXiv file capture pass.** **Step 8 summary:** address cleaning pass on all four sites; file capture pass on Canvas (after the fix), Gradescope and arXiv (after the fix), and no attached file available to test on Ed; page HTML with no credential-like values on Ed and arXiv; page HTML on Canvas and Gradescope holds the sites' own tokens (CSRF tokens, session JWTs, signed links), open for Lawrence's decision. Closed on 2026-12-12: pages kept as served, per Lawrence on PR #41, Dec 12. Decision on page-embedded tokens: pages kept as served, per Lawrence on PR #41, Dec 12. Saved Canvas and Gradescope pages hold short-lived site tokens.
- [x] **Step 9.** A Codex CLI session: discover the tools, search, then fetch, with the library compared before and after to show nothing changed (US-22 evidence). Done on 2026-12-12 with Codex CLI 0.177.1 and the real library after a reset (course "INFO 5940 Real Check": a synthetic setup page and a public arXiv paper saved with the extension). list_courses returned the one course (`isError: false`); search_course for "attention" returned status ok with 2 hits, the first ref pointing to the paper's PDF; fetch_passages on the first ref returned a page-1 quote with `complete: true` and `missing: []`; asked to delete or edit, Codex said no course-copilot tool can and listed the six read tools. Before and after snapshots through the HTTP routes (ids, versions, job states, SHA-256 of every original) were identical.
- [x] **Step 10.** Update `aidlc-docs/construction/u-01/code/code-summary.md` and the README sections for the extension and MCP setup. Written on 2026-12-10 for the work so far; updated on 2026-12-12 with the Step 8 and Step 9 results (code summary, extension and MCP READMEs, root README section), using placeholders instead of personal paths and redacted addresses only. Updated again on 2026-12-12 after Lawrence's decision (pages kept as served, per Lawrence on PR #41, Dec 12). Closed on 2026-12-12.

## Testing

`npm test` and `npm run typecheck` pass before each push. Extension logic that does not need Chrome (`clean-url.ts`, `transfer.ts`) has unit and property tests. The popup and the real LMS saves are checked by hand in Step 8 and recorded in Build and Test.

## Not in this plan

Automatic saving, OCR, media capture, a hosted MCP, any write tool, ChatGPT plugin support, and changes to `src/library/`.

## Issue 29 — two more read tools

These tools call library routes and do not open SQLite. Both are on `lawrence/deadlines` in pull request 30. `get_deadlines` does not require a course id. An optional course list limits it. The tool list is eight read tools. Both return the library JSON unchanged.

- [x] **Step 11. List the course's files.** `list_course_documents` calls `GET /courses/:courseId/documents` once per course. Omit `courses`, or pass an empty list, for every course. One id or several limit it. Each requested course is returned, including one with no files. An unknown course is `not_found`. A library without the route is `not_available_yet`, never an empty list. Added on `lawrence/deadlines` in pull request 30.
- [x] **Step 12. Read deadlines.** `get_deadlines` calls `GET /deadlines` with the same `start`, `end`, `include_past`, and optional course list. It does not parse dates itself. An unknown course is `not_found`. A library without the route is `not_available_yet`, never an empty list. Added on `lawrence/deadlines` with the route, in pull request 30.


## Steps 3–4 presentation refinement and consolidated UI handoff (2026-12-12)

**Authorization:** Lawrence reviewed the proposed light/dark popup design (reuse library color, type and spacing tokens; 10px radius, 44px controls; clear results and scrollable files; no capture/download changes) and explicitly directed "go ahead. do it. follow AI-DLC. check edge cases, and make sure the UI design is clean." This is a presentation correction within the existing approved Steps 3–4 / US-01 and US-03, not a new feature or workflow stage. The approved capture contracts, download reason wording, manual Step 8 and Safi's capture/MCP ownership remain intact. Iris is asked to own the consolidated UI follow-up; no acceptance is presumed.

- [x] **UI Step A.** Integrate PR #40 into PR #38 (base remains PR #32); preserve both branches' audit/plan records, never merge into Construction here.
- [x] **UI Step B.** Update `src/extension/popup.html`, `popup.css`, `popup.ts` in place. Share design tokens with the app by extracting its root token block to `src/ui/tokens.css`, imported by the application stylesheet and copied into the popup output via `scripts/build-extension.mjs`; inspect UI build script to ensure bundling supports this. Preserve native course selection, unchecked files, disabled unsupported media, independent outcomes and explicit Save. Follow browser/system light/dark preference without claiming the app's origin-local theme setting is shared. Keep loading, disconnected, empty, many files, long/unbroken names, partial failure, saving and retry states readable. No capture, transfer, API or permission changes. Use safe DOM text and stable IDs, accessible focus and status.
- [x] **UI Step C.** Add `tests/extension/popup.test.ts` using the existing happy-dom/Vitest setup and mocked capture dependencies; check no auto-save, inbox/course selection, empty lists, long/many files, unsupported media, status for partial/all failure, neutral not-selected rows, repeated-click protection and busy controls. Regression tests authored; execution status recorded separately. Run local isolated checks where possible; actual extension build, full suite, typecheck, real Chrome/LMS and live Ask checks stay pending unless executed. Partial PBT: no new pure serialization or versioning contract; if a new pure status derivation is introduced, exercise its invariants.
- [x] **UI Step D.** Update design/code summary, state and audit. Use one review PR; request Iris's review and take-over, supersede #40 only after its changes/history are in #38. Keep PR #32 unchanged. Integrated checks and reviewer acceptance required before merging.

Security and resiliency extensions disabled per state. INFO5940 applicable constraints: approved scope, root application files, no secrets, real test evidence and audit; no shared Build and Test completion or Operations. No new dependencies.

### Consolidated UI verification and handoff

- PR #40 is incorporated into #38 through merge commit `93c94a2e01019d220b17284a7e5f7ccdfbc8ed71`; GitHub comparison confirms the original #40 head is an ancestor. Its audit entry and library-plan addendum remain intact. #40 was closed as superseded, not merged into Construction. #38 still targets PR #32; the harness/backend is not changed by the UI diff.
- Popup source, shared tokens, build wiring, and regression tests committed. No additional dependencies, extension permissions, capture or transfer logic. System light/dark follows browser preference; the library's separately persisted theme is not synchronized across origins.
- Isolated Chromium verification passed using hash-verified copies of the committed popup HTML, CSS, tokens and TypeScript, transpiled with local TypeScript, with mocked Chrome and imported library/capture dependencies. All 18 layout combinations (320/375/384px, light/dark, 0/1/60 files; before and after save) passed overflow, scroll and 44px main-control assertions. Tested very long and markup-like names as text, explicit selection and no automatic save, exact request, busy guard, unsupported-media state, neutral skipped rows, partial/all failures, nothing stored, empty reply, transport/worker failures and retry. Four startup failures (library, missing tab, tab-query failure, restricted page) passed. Two screenshots captured from this isolated browser fixture, not a loaded unpacked extension.
- Prior #38 isolated 255 subsets / 2,040 toggle cases and #40 isolated 48 frame checks retained. No full repository checkout (GitHub DNS restriction), so `npm run typecheck`, `npm test`, `npm run build:ui`, `npm run build:extension`, real Chrome/LMS capture and integrated React/local-model Ask checks remain pending. The new Vitest regression suite is authored, not executed. No integrated acceptance or shared Build and Test advancement.
- Iris (`irisli0926`) was successfully requested as reviewer and assigned to #38, tagged in the description, and asked in [the handoff comment](https://github.com/lawrencegranda/INFO-5940-project/pull/38#issuecomment-7661387094) to take over the UI review, refinements and integrated tests. Acceptance and code-generation review remain pending. Safi retains capture/MCP logic ownership; Lawrence retains harness/integration review. PR remains draft until those checks and review are complete.

### Iris's review fixes (2026-12-13)

Iris took over PR #38 and approved fixing every finding from her review ("如果还有什么其他问题，一并修掉"). Presentation and popup state only: no capture, transfer, API, manifest or permission change. Safi keeps capture acceptance.

- [x] **Popup width.** Iris loaded the unpacked build in Chrome and the popup opened about 125 px wide with one letter per line. Cause: `body { width: 384px; max-width: 100vw; overflow-wrap: anywhere }`; Chrome sizes a popup to its preferred width while the window is still narrow, so `100vw` held it there. Fixed in `popup.css`: no viewport-relative width, body `overflow-wrap: break-word`, and `anywhere` only on file names. Reproduced and checked with the built popup in a 120 px window: body 120 px before, 384 px after.
- [x] **Results in view.** Only the file list scrolls inside the popup; the results list grows. After a save, `popup.ts` scrolls the results into view and moves focus to their heading (`tabindex="-1"`). A partial failure now uses the problem colour.
- [x] **Long names in results.** The result text column is `minmax(0, 1fr)`, so a long unbroken file name wraps inside its row instead of widening the popup (found while checking the width fix).
- [x] **Tests.** `tests/extension/popup.test.ts` could not load under happy-dom (`new URL(..., import.meta.url)` is not a file URL, and happy-dom has no global `Option`). The test now reads files from the repository root, `popup.ts` builds options with `document.createElement`, and the page's script tag is left out of the test DOM. New regressions: the body width does not depend on the viewport, long names break inside rows, only the file list scrolls, a partial failure uses the error tone and focuses the results heading. The width regression fails on the previous `popup.css`.
- [x] **Checks (worktree at PR head plus these fixes, `npm ci`).** `npm run typecheck` passed; `npm test` 71 files and 755 tests passed (2 todo, 1 skipped file); `npm run build:ui` and `npm run build:extension` passed. The built popup was checked in a browser harness with a mocked Chrome API, light and dark, at a 120 px and a 384 px window, with 4 and 60 files, long names and a partial failure. Not a loaded extension.
- [ ] **Real extension.** Iris reloads the unpacked build in Chrome and checks the popup's width and a real save on an ordinary page and an LMS page; Safi confirms capture acceptance (Step 8 stays Safi's).

### Plain popup wording (2026-12-13)

Iris used the fixed popup on a Canvas discussion and found it hard to read: a hidden Canvas helper frame showed as a file named `post_message_forwarding` with "blocked embed". She decided to keep the popup, with no side panel, and asked that whatever is read be shown in words a student understands.

- [x] **Popup presentation (`popup.html`, `popup.ts`, `popup.css`).** The header shows the page title (else the site). Only downloadable files are checkboxes, each with a plain type tag. Media and other-site items are one closed line with plain reasons. The Save label counts the chosen files. Results show only what the student chose. Status lines use plain words. An "Open … in the library" link appears after a save. No change to `discover.ts`, `save-flow.ts`, the worker, transfer, the library API, the manifest or permissions. One consequence for Safi: other-site items can no longer be ticked. They were never downloaded, but ticking one used to send the library a save with reason `blocked embed` for its log.
- [x] **Tests.** `tests/extension/popup.test.ts` covers the page title, files only as checkboxes with types, the folded line and its reasons, no "blocked embed" or "Files on this page" wording, the Save label count, results limited to chosen items, plain status lines and the library link. 63 extension tests pass, 756 in the full suite; typecheck and both builds pass. Viewed in the mocked harness, light and dark.
- [ ] **For Safi (capture logic).** `findEmbeds` lists every `iframe[src]`, including hidden helper frames such as Canvas's `post_message_forwarding`; skipping hidden or zero-size frames would remove them at the source. He also needs to confirm the change for other-site items above, and capture acceptance.

### Capture follow-ups built by Iris (2026-12-13)

Built on a branch stacked on PR #38 from `u-01-remove-and-capture-followups-code-generation-plan.md` (Steps 3–6), after Iris's real Canvas save. Iris decided to change capture herself and have Safi review it afterwards. Business rules 38–40.

- [x] **Hidden items (the "For Safi" item above).** `findEmbeds` no longer lists a frame, embed or object the student cannot see (`checkVisibility()` false, zero size, `aria-hidden`, `width`/`height` 0, `about:blank`). Never by name.
- [x] **One Canvas file, one row.** `/files/<id>`, `/files/<id>/download` and the current page's own file are one row with the download address; "Download " is dropped from its label. Canvas's document viewer frame is skipped when the page's file is already listed.
- [x] **Saved before.** `transfer.ts` and `save-flow.ts` pass the library's new `copy` through ("Saved", "Saved a new copy", "Already saved, nothing changed"). The popup reads `GET /places` (no new permission).
- [x] **No tokens in saved pages.** `scrub.ts`: the sent page and a ticked UTF-8 web page file lose credential parameters (`cleanUrl`'s list, now with `blob`), inline script bodies, and JWTs in attributes. A saved web page is the page with its secrets removed, not its exact bytes. This answers part of Step 8's check for tokens.
- [ ] **Safi reviews** the four changes above, and Step 8 (real saves and capture acceptance) stays his.
