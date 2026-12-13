# U-01 Library Screens Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Owner:** Iris (M-02 Library UI; C-02)
**Status:** Approved. Iris answered all eight questions in [u-01-library-screens-questions.md](u-01-library-screens-questions.md) on 2026-12-07. Lawrence approved the plan and confirmed Questions 2, 3, and 7 on issue 14 at 2026-12-07T02:29:10Z ([comment 7469867442](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442)). The approval is recorded in `aidlc-docs/audit.md`. This revision, made at Step 0, applies his confirmation and his later directions; the changes are listed under "Changes since approval".
**Branch:** `iris/library-screens`, started from `construction/01-functional-design` at `2b89666` (pull request 15). Step 0 merged `construction/01-functional-design` at `dbcfacb`, which includes pull requests 16 through 21. Not from `main`, and not from `lawrence/metadata-ask`.

## Changes since approval

Each change comes from Lawrence on issue 14. None adds a screen beyond what the approved plan lists.

| Change | Source | Where in this plan |
| --- | --- | --- |
| Iris, not Lawrence, adds `jobs.kind` and the per-kind job fields. The job created at save has kind `text-read`. The inbox and the course document read include, for each document, the latest job of each kind that already exists: `id`, `kind`, `status`, `message`, `attempts`. No empty jobs are inserted for word search, summary, or meaning search. | [Comment 7469867442](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442) | Question 3 row, shared files, Step 5 |
| Iris adds `GET /courses/:courseId/hits?q=&limit=` returning Xiaolong's `SearchResult`, and `POST /courses/:courseId/passages` with `{ refs }` returning `FetchResult`, with no extra fields, once `searchCourse` and `fetchPassages` are exported. `GET /courses/:courseId/search` stays `{ documentId, text }`. Safi's MCP tools also call these two routes. | [Comment 7469867442](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442) | Shared files, Step 7a |
| The inbox shows Chloe's filing suggestion from `GET /documents/:documentId/filing-suggestion`, with a button that files through the metadata route. The student still confirms the course. | [Comment 7535538945](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7535538945) | US-09 row, screen rule 10, Step 5 |
| `GET /courses/:courseId/conflicts` is Chloe's route and is already on the shared branch. The conflicts screen stays in the later addendum. | [Comment 7522911494](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7522911494) | Later addendum note |

This plan builds the library page that the student opens in the browser at `http://127.0.0.1:4310/`. The page is React, bundled by esbuild (Question 1). It only calls the library's routes. It does not open the database, does not read `data/`, and does not call a model. It does not change the save, version, course-gate, or job rules from Lawrence's work.

## Answers this plan follows

| Question | Answer | What it means here |
| --- | --- | --- |
| 1. How the screens reach the browser | B | React screens in `.tsx` files. esbuild bundles them into `dist/ui/`. The build runs inside `npm start`. |
| 2. Who adds the page route | A, confirmed | Iris writes `src/ui/serve.ts` and adds the one `server.ts` call. `GET /` and listed files under `GET /ui/...` are served. Any other path, including one that escapes the built files, returns 404. |
| 3. Job status per document | D, confirmed with a change | Iris adds `jobs.kind` and the latest job of each existing kind to every document in `GET /inbox` and the course document read. One request fills a row, and new job kinds from Chloe and Xiaolong appear without another change. |
| 4. Remembering a local file | A | Chrome's file picker. The page keeps the file handle and a random `importIdentity` in IndexedDB. Re-import uses the same identity. A dropped file is a new identity. |
| 5. Which screens | A | Import, inbox, job status, course reading, the same-document notice, filing and metadata correction, and Ask. |
| 6. Testing | A | Vitest and fast-check for pure modules. `happy-dom` and `@testing-library/react` for screen example tests. A manual click-through in Build and Test. |
| 7. The Split button | A, confirmed | Notices and flags are shown. Split is disabled with "Not available yet" until a split route exists. |
| 8. Showing an original | A | The page reads the first bytes and shows PDF, sandboxed HTML, or text. Anything else downloads. |

**Later addendum, not part of these steps (Question 5):** the course facts, conflicts, relations, and summaries screens (US-11, US-14, US-16, US-17, US-18) are added to this plan as a short addendum after Chloe's routes for them are on `construction/01-functional-design`. That addendum is approved before its code is written. At Step 0, Chloe's conflicts route `GET /courses/:courseId/conflicts` is on the shared branch; routes for course facts, relations, and summaries are not yet.

## What this plan starts from

| Source | What it gives this plan |
| --- | --- |
| `construction/01-functional-design` at `dbcfacb` | Routes in `src/library/server.ts`: `POST /saves`, `POST /documents/:d/metadata`, `GET /inbox`, `GET /courses`, `GET /courses/:c/documents/:d`, `.../history`, `.../original?version=`, `GET /courses/:c/search?q=`, `GET /courses/:c/conflicts`, `GET /documents/:d/filing-suggestion`, `GET /jobs/:j`, `POST /jobs/:j/retry`. Document metadata with `revision`, the 409 conflict body, course moves, the `unsupported` job status, and a job message on a successful read with omissions. No route serves a page. The `jobs` table has no `kind` column, and documents do not carry their jobs yet. `searchCourse`, `fetchPassages`, and the Ask route are not there yet. |
| `u-01-metadata-ask-code-generation-plan.md` | The `POST /courses/:c/ask` contract. Its code waits for Chloe's text read and Xiaolong's search and gateway. |
| `u-01-model-search-code-generation-plan.md` on `xiaolong/model-search` | The search result shape in its section 4.2. The course search screen follows it once it is on `construction/01-functional-design`. |
| `aidlc-docs/construction/u-01/functional-design/frontend-components.md` | Rules for the inbox, job status, same-document notice, and course reading. It does not design import, filing, metadata correction, history, or Ask. |
| `aidlc-docs/inception/application-design/components.md` and `component-methods.md` | C-02 responsibilities. Ask state is kept per course while the student moves between screens, and a late answer never lands in another course or over a newer question. |
| `aidlc-docs/construction/u-01/infrastructure-design/infrastructure-design.md` | The page is served by the library on `127.0.0.1` port 4310. No other machine or service. |
| The prototype `src/ui/` and `scripts/build.ts` on `safi/prototype-improvements` | Reference only for the React and esbuild setup. Its code is not copied. |

## Where the code goes

All paths are at the repository root, outside `aidlc-docs/`.

| Path | Purpose |
| --- | --- |
| `src/ui/index.html` | The page shell. Loads the bundle and the styles. |
| `src/ui/styles.css` | Page styles and design tokens, including the frame, course colours, and both themes (screen rules 14 to 16). |
| `src/ui/main.tsx` | Mounts the React app and the shared frame: the navigation panel with Import, Inbox, Courses, Ask, the student's courses, and the theme switch. |
| `src/ui/serve.ts` | Answers `GET /` and `GET /ui/...` from a fixed list of built files in `dist/ui/`. Any other path gets 404. |
| `src/ui/api.ts` | One typed function per library route. Builds paths with encoded ids and sends saves as base64. |
| `src/ui/view.ts` | Pure display rules: job labels, date labels, original-type detection, tag text, file names, item names, and the week tabs. |
| `src/ui/import-memory.ts` | Remembers picked local files and their `importIdentity` in IndexedDB. |
| `src/ui/ask-state.ts` | Pure per-course Ask state: draft, pending request id, result, error. |
| `src/ui/screens/Import.tsx` | US-02 import screen. |
| `src/ui/screens/Inbox.tsx` | Unfiled inbox, with job status and the Filing button. |
| `src/ui/screens/Course.tsx` | The Courses page (Coming up across all courses), one course's page, the check page for one item, and the files page with word search. |
| `src/ui/screens/Document.tsx` | The saved file page: original viewer, saved copies, dates in the file, notices, job status, and retry. |
| `src/ui/screens/Metadata.tsx` | Filing and metadata correction form. |
| `src/ui/screens/Ask.tsx` | Course Ask screen. |
| `scripts/build-ui.ts` | esbuild bundle of `src/ui/main.tsx` into `dist/ui/`, plus `index.html` and `styles.css`. |
| `tests/ui/generators.ts` | Shared fast-check generators for UI tests. |
| `tests/ui/*.example.test.ts(x)` | Example tests. Screen tests run in `happy-dom`. |
| `tests/ui/*.property.test.ts` | Property tests, in separate files. |

Shared files this plan changes, each announced in the group chat first:

- `src/library/server.ts`: one call to `src/ui/serve.ts` (Question 2), and the `/hits` and `/passages` routes (Step 7a). Lawrence reviews the diff.
- `src/library/store.ts` and `src/library/jobs.ts`: the `kind` column on `jobs`, added with the existing `ALTER TABLE ... ADD COLUMN` pattern and default `text-read` so an existing `data/library.sqlite` keeps working, and the latest job of each kind on the inbox and course document reads (Question 3). Lawrence reviews the diff.
- `package.json`: `react` and `react-dom`; dev dependencies `esbuild`, `@types/react`, `@types/react-dom`, `happy-dom`, `@testing-library/react`, and its required peer `@testing-library/dom`; a `build:ui` script that `npm start` runs first. Xiaolong and Chloe also add packages, so the lockfile is regenerated with npm when the branches merge.
- `tsconfig.json`: the JSX setting for React. This is Lawrence's file.

`dist/` is already gitignored. Every button, input, link, and form has a stable `data-testid` named `{screen}-{element}-{role}`, for example `inbox-retry-button` or `metadata-title-input`.

## Changes from Iris's design review

On 2026-12-10 Iris reviewed the first Step 7 build (a file browser, commit `90f7a98`, local) and judged it not useful to a student. Five clickable mockups followed; she approved mockup 5.1 and two decisions that go with it. The design and its reasons are in `aidlc-docs/construction/u-01/functional-design/course-page-journey.md`; the rules are screen rules 14 to 22. Every step is logged in `audit.md`. No library change: the pages use routes that already exist.

| Change | Where in this plan |
| --- | --- |
| The course pages are built around assignments and exams, not files: "Coming up" across all courses on the Courses page and for one course on its page, items whose files give different dates first, and a check page per item that shows every file that dates it. | File list, Step 7 |
| The conflicts part of the addendum moves into Step 7, because `GET /courses/:courseId/conflicts` is already on `construction/01-functional-design` and on this branch. Summaries stay in the addendum. | Step 7, hand-offs |
| One frame for every screen: a dark navigation panel, a light main area, and a tinted side panel. Import and Inbox move into it unchanged. | File list (`main.tsx`, `styles.css`), Step 7 |
| New design tokens for the frame, six course colours, a 48px space, and an easing curve; and an Auto, Light, and Dark theme switch. | File list (`styles.css`), Step 7 |

## Stories this plan covers

| Story | What this plan builds |
| --- | --- |
| US-02 Import a local document | The import screen. Each picked file is sent to `POST /saves` with its remembered `importIdentity` and an optional course. An empty or unreadable file shows the library's reason. |
| US-08 Separate courses (screen part) | Course screens read one course at a time. A not-found read shows "Not in this course" and says nothing else about the file. |
| US-09 Review uncertain filing (screen part) | The inbox lists unfiled files and shows Chloe's filing suggestion for each. A suggested course is filed only when the student presses "File in this course", which calls the metadata route. Otherwise filing is manual through the same route. |
| US-10 Correct metadata (screen part) | The form sends all five fields with `expectedRevision`. A 409 reloads the latest values and tells the student. |
| US-12 Inspect source and capture details | First-saved and last-confirmed dates, labelled separately. An unknown date says unknown. |
| US-13, US-15 History (screen part) | Version list with the current version marked, and the original of any version. |
| US-23 Recover processing gaps (screen part) | Each job kind's status with honest labels for `pending`, `succeeded`, `failed`, and `unsupported`, the reason, and a Retry button that can be pressed any number of times. |
| US-25 Operate without a model | Every screen except Ask works with no model installed. |
| US-26 Ask (screen part) | Per-course question draft, pending state, result, and error. Citations open the cited spot. Retrieval-only and insufficient-evidence results are labelled. Waits for Lawrence's Ask route. |
| US-07 Equations and diagrams (viewing) | The original viewer shows the saved PDF or page as it was saved. |

## Screen rules this plan adds

Step 0 added these to `frontend-components.md` under "Library page screen rules". Rules 10 and 11 come from Lawrence's later directions on issue 14.

1. The import screen shows one result row per file. A file that stored nothing shows the reason and is not listed in the inbox.
2. A job label never says done unless that job's status is `succeeded`. `pending` says "Waiting". `failed` and `unsupported` show the library's reason and Retry.
3. First saved and last confirmed are shown as two labelled dates. A capture date is not shown as proof that the course website still says the same thing.
4. The metadata form sends every field every time. A 409 does not overwrite the newer edit. The form reloads it and says so.
5. A course screen shows only what that course's routes return. A 404 shows "Not in this course".
6. Ask keeps the draft, pending request, result, and error per course while the student moves between screens. A response is applied only if its course and request id match that course's latest request. A question in course A never changes course B. A page reload clears Ask; nothing about Ask is saved.
7. The Ask screen does not offer save, edit, retry, or file actions inside an answer.
8. An original shown as HTML is in a sandboxed frame with scripts off.
9. A same-document notice shows a disabled Split button with "Not available yet" until a split route exists.
10. The inbox shows the filing suggestion for an unfiled file. `suggested` shows the course title and a "File in this course" button that files through the metadata route. Nothing is filed without that click. Every other result means the student files by hand; `rejected` also shows its error.
11. Course search tells "no match" apart from "search is not available". An `ok` result with no hits says nothing matched. `index_unavailable` says search cannot be read right now and offers the course's document list instead.

Rules 12 and 13 (inbox and import, 2026-12-09) and rules 14 to 22 (frame, theme, course colours, Coming up, dates that differ, item names, collapsing, motion, files, 2026-12-10) were added later after Iris's reviews. They are in `frontend-components.md`.

## Model check

No file in this plan calls Ollama or any other model. The Ask screen calls `POST /courses/:c/ask` only, and that route is Lawrence's. With no model, the screen shows the route's retrieval-only or error result as the route labels it.

## Generation steps

All code is generated by the coding agent with the AI-DLC rules loaded, one step at a time, and each step is checked off here when done. A problem found later is fixed in this plan or the design first and then regenerated.

- [x] **Step 0. Record, branch update, and rules.** Log the team's approval in `aidlc-docs/audit.md`. Update `iris/library-screens` from `construction/01-functional-design` at `f52b861` or later. Add the screen rules above to `aidlc-docs/construction/u-01/functional-design/frontend-components.md` as a new section. Lawrence answered the `server.ts` call (Question 2), the per-kind job fields (Question 3), and the `tsconfig.json` JSX setting in his approval: all three are Iris's. Done: approval logged, `construction/01-functional-design` at `dbcfacb` merged, rules added, and this plan revised.
- [x] **Step 1. React setup and serving.** Announce the `package.json` and `tsconfig.json` changes in the group chat first. Add the packages, the JSX setting, and the `build:ui` script. Write `scripts/build-ui.ts`, `index.html`, `styles.css`, `main.tsx`, and `serve.ts`. Add the `server.ts` call. Done: `@testing-library/dom` was also added as a dev dependency, because it is a required peer of `@testing-library/react` that npm did not install on its own. A listed file missing from `dist/ui/` answers 503 with how to build the page; every unlisted path answers 404. Each screen shows "This screen is not built yet." until its step. Example tests: `GET /` returns the page; a built bundle file is served; `GET /ui/../store.ts`, `GET /ui/../../data/library.sqlite`, and any unlisted file return 404.
- [x] **Step 2. Route client.** Write `api.ts`. Example tests start the library on a test port, as `server.example.test.ts` does, and call each route through `api.ts`, including a read for another course that returns not found and a metadata edit that returns 409. Done: every call returns `ok`, `not-found`, `conflict` (with the newer revision), or `error` (the library's own message, or "not answering" when the library is off). Types are imported from the library with `import type`, so the page bundle holds no library code. `filingSuggestion` is included for Step 5. The conflicts route stays out until the addendum.
- [x] **Step 3. Display rules.** Write `view.ts` with example tests for each job status, each date case, and the four original kinds. Done: `jobView`, `jobKindLabel`, `dayLabel`, `savedDates`, `originalView`, `parseTags`, and `formatTags`. `originalView` uses the library's own `detectFormat`, so the page shows a file the way the library read it. An unknown job status is shown as it is and never as done.
- [x] **Step 4. Property tests for the pure parts.** Write `tests/ui/generators.ts` and `tests/ui/view.property.test.ts`. Generators draw course ids, document ids with slashes, spaces, and non-ASCII text, file bytes, tag lists, and job records with every status and kind. Cover: a route path built by `api.ts` and matched by the server's pattern gives back the same ids (round-trip); bytes encoded for a save and decoded the way the server decodes them are unchanged (round-trip); tag text formatted and parsed again gives the same tags (round-trip); no job status other than `succeeded` gets a done label (invariant); type detection never throws and returns one of the four kinds (invariant). Log the fast-check seed, read from `FAST_CHECK_SEED` as the library tests do. Done, plus a live-library property: a document saved under any course id is read back in that course and not in another. Passed under seeds 20261205, 1, 42, 777, 2026, and 31337. What the properties found: (a) ids `.` and `..` cannot travel in any URL path, even percent-encoded, so the page must never make them; (b) the store cuts a course id at a NUL character, which is Lawrence's code and is for him to decide; (c) saving exactly the same bytes again returns the existing document in the course it was first filed in.
- [x] **Step 5. Job kinds, inbox, and job status.** First the library change (Question 3): add `kind` to `jobs` in `store.ts` with `ALTER TABLE jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'text-read'`, create the save job with kind `text-read`, and add a `jobs` list (`id`, `kind`, `status`, `message`, `attempts`, the latest job of each kind that exists) to each document in `GET /inbox` and the course document read. No empty jobs are inserted. Example tests in `tests/library/`: a new save lists one `text-read` job; a retried job shows its new status; a database made before the column still opens and its jobs read as `text-read`. Ask Lawrence to review the `store.ts` and `jobs.ts` diff. Then write `Inbox.tsx`, with the filing suggestion and its "File in this course" button (screen rule 10), and the job part of `Document.tsx`, with `happy-dom` example tests, including a failed job, an `unsupported` job, Retry, a `suggested` filing that files only on click, and a `no-model` result that leaves manual filing. Done: `store.ts` adds `kind` to `jobs` and a `jobs` list to every document read; `jobs.ts` needed no change; `tests/library/job-kinds.example.test.ts` covers new saves, retries, new versions, same bytes, and a database made before the column. The inbox and `JobList` were designed with the ui-ux-pro-max and frontend-design skills at Iris's request: a ledger with numbered rows, serif titles, system fonts only, and job state as text plus a shape. The filing suggestion runs when the student presses "Suggest a course", so the local model is not called for every row on every visit. Manual filing comes with the metadata form in Step 8. Open point: the document reads carry no file name or web address, so a new save shows as "Untitled file" until the student gives it a title; showing the source would need a library change that is Lawrence's to approve. Revised on 2026-12-09 after Iris reviewed the screen: the inbox became a list with a details panel, grouped as "Couldn't read", "Still reading", and "Ready to add"; the wording was made plainer (screen rules 2, 3, 10, and 12); and, at Iris's request, the course is chosen with a dropdown of her courses ending in "New course…", with the model's suggestion preselected for the selected file. That brings the course choice forward from Step 8; Step 8 keeps the title, folder, tags, and authority note form and moving a document back to the inbox. `newCourseId` in `view.ts` makes ids for new courses, with example and property tests.
- [x] **Step 6. Import.** Write `Import.tsx` and `import-memory.ts`. The save answer does not say which course the document is in. Bytes already saved return the existing document, which stays in its first course, so the result row reads the document's course before it says where the file went. Example tests: a picked file is saved with its remembered identity; picking the same file again with changed bytes uses the same identity; a dropped file gets a new identity; an empty file shows the library's reason. Done 2026-12-09, redesigned with Iris the same day (screen rule 13): `src/ui/import-memory.ts` keeps each picked file handle with a random `importIdentity` in IndexedDB and reuses it when `isSameEntry` matches; dropped files and folders get a new identity. `src/ui/import-queue.ts` holds the page visit's imports outside React, sends four files at a time, stops when the library stops answering, marks files not sent when the student stops, and asks where a document is only when the save answer cannot tell (bytes already saved, or a file picked before). `src/ui/screens/Import.tsx` has "Add to", a full-width drop area that takes folders, and results below with a summary, status filters, name search, groups that open and close, and paging. Picking the same file again with "Choose files" replaces the separate re-import button. Example tests in `tests/ui/import-queue.example.test.ts` and `tests/ui/import.example.test.tsx`; no property test, since the pure parts are wording and grouping. 417 tests pass.
- [x] **Step 7. Course pages.** Reopened on 2026-12-10 after Iris's design review (see "Changes from Iris's design review"). Build mockup 5.1 to screen rules 14 to 22, from `course-page-journey.md`. (1) The frame in `main.tsx` and `styles.css`: the navigation panel, the new tokens, the theme switch, and Import and Inbox inside it unchanged. (2) `api.ts`: `readConflicts` for `GET /courses/:courseId/conflicts`. (3) `view.ts`: item names, the week tabs, and where an item is written. (4) `Course.tsx`: the Courses page with Coming up across all courses, one course's page, the check page, and the files page with the existing `/search` word search until Step 7a. (5) `Document.tsx`: the saved file page, keeping the original viewer, versions, notices with the disabled Split button, and jobs built in the first pass. Example tests: another course's document shows only "Not in this course"; each original kind; an item whose files differ shows every date and picks none; an item whose files agree shows the date and the count; an empty week links the next item; every expander collapses again; the theme choice is kept and applied; Import and Inbox tests still pass in the frame. Then the demo on port 4310 and a check at 1440 px light and 375 px dark. First pass, kept for the record: on 2026-12-10 commit `90f7a98` (local, not pushed) added `GET /courses/:courseId/documents` and file names (`places`) on document reads, both approved by Lawrence on issue 14 and both still used, and a file-browser course page that Iris rejected and that this step replaces. Done 2026-12-10, built from mockup 5.1 (local, not pushed): the shared frame in `App.tsx` (navigation panel, course list with colours, Auto/Light/Dark switch applied before first paint by an inline script in `index.html`, `theme.ts`), Import and Inbox inside it; tokens as `light-dark()` pairs in `styles.css`; `readConflicts` in `api.ts`; item names, week tabs, "written in", course colours, and quote excerpts in `view.ts`; the Courses home, one course, the check page, and the files page in `Course.tsx`; the saved file page in `Document.tsx`. Two findings: a stored fact's `quote` is its whole passage, so the page shows only the quote's own sentences that name the item and give a date (`quoteExcerpt`); and a web page saved without a title is named by its address. Import's longer list gained "Show fewer" for rule 20. `npm test` 481 passed; typecheck clean; demo checked at 1440 px light and 375 px dark.
- [x] **Step 7a. Search routes.** Starts when Xiaolong's `searchCourse` and `fetchPassages` are exported on `construction/01-functional-design`. Add `GET /courses/:courseId/hits?q=&limit=` (returns `SearchResult`) and `POST /courses/:courseId/passages` with `{ refs }` (returns `FetchResult`) to `server.ts`, with no extra fields. `GET /courses/:courseId/search` is left unchanged. Example tests: a match returns `status: "ok"` with hits; no match returns `ok` with empty `items`; an unreadable index returns `index_unavailable`; another course's passages are not returned. Switch the files page search to `/hits`, with screen rule 11. Tell Safi in issue 14 when the routes are on the shared branch. Ask Lawrence to review the `server.ts` diff. Done 2026-12-11 on `iris/library-screens` after merging the shared branch (`b56240c`): both routes return `searchCourse` and `fetchPassages` results unchanged; a `/passages` body without a `refs` list gets 400. The files page searches text through `/hits` (limit 50) and shows the best-ranked passage of each file; `index_unavailable` says only file names were searched and offers "Show all files". 564 tests pass. Waiting for Lawrence's review of the `server.ts` diff and the merge into the shared branch before Safi is told.
- [x] **Step 8. Filing and metadata.** Write `Metadata.tsx`. Choosing a course for an inbox file was built in Step 5; this step reuses `newCourseId` for any new course. A new course id made by the page has no control characters and is never `.` or `..` (Step 4 findings). Example tests: filing an inbox file into a course; a stale edit gets 409 and the form shows the newer values; moving a document back to the inbox clears the folder. Done 2026-12-11: `src/ui/screens/Metadata.tsx` puts a "Details" section at the top of the saved file page's side panel (course, folder, tags, the student's note) with an "Edit" / "Cancel" control (rule 20). The form sends every field with the loaded revision (rule 4); a 409 reloads the newer details into the form and says so; choosing "Inbox (no course)" turns off and clears the folder; a new course needs a name and gets its id from `newCourseId`; after a move the page opens the file's new place (another course, or the inbox). Tags use the existing `parseTags`/`formatTags`. 572 tests pass. Checked in the demo at 1440 px light and 375 px dark, including a real save, a move to the inbox, and a stale revision getting 409.
- [x] **Step 9. Ask state.** Write `ask-state.ts` with example tests and `tests/ui/ask-state.property.test.ts`. The property test runs random sequences of ask, switch course, response, error, and late response, and checks after every step: a response whose course or request id does not match that course's latest request changes nothing; course B's entry never changes from a course A event; the draft survives switching courses. Log the seed. Done 2026-12-11: `src/ui/ask-state.ts` is a pure reducer over `switch`, `type`, `ask`, `answer` and `error` events, generic over the answer type so it does not import the unmerged Ask route (Step 10 uses `AskResult`). Asking takes the trimmed draft and empties the box; an error puts the question back unless the student typed again; a blank draft is not asked. Seven example tests, and the property test (seed from `FAST_CHECK_SEED`, default 20261205, logged) runs 300 sequences of up to 80 steps; asks type a question first when the box is empty and asks and late answers are weighted up, after a first version was found to almost never have a question waiting. Two broken reducers (an answer applied without its request id; a switch that copies every entry) both fail it. 580 tests pass.
- [x] **Step 10. Ask screen.** Starts when Lawrence's Ask route is on `construction/01-functional-design`. Write `Ask.tsx` on `ask-state.ts`. Example tests use the real route with Xiaolong's `fakeGateway`: a cited answer, retrieval-only, insufficient evidence, an error, and a course switch while a question is pending. Done 2026-12-11, after merging the shared branch with PR 25 (`00d6fc2`), following the "Recommendations for our Ask screen" in Iris's research notes. `src/ui/screens/Ask.tsx` is one question and one result, not a chat, at `#/ask/<courseId>`, with the course chosen in a dropdown. The `ask-state.ts` reducer is held in `App.tsx` (`useAsk`), so a waiting question keeps going while the student is on another screen; other courses with a question are named as Waiting or Answered. `api.ts` gains `ask` and `readPassages`. An answer's citations are ids, so the quoted words come from `/passages` and file names and saved dates from the course's file list; they are listed under the answer as "Sources this answer cites (n)", grouped by file, with no inline [1] markers. Retrieval-only, no-evidence, search-unavailable and error use the research notes' headings and wording; an error puts the question back in the box and offers no Retry (rule 7). When the course's files give different dates for an item still ahead (`/conflicts`), one line above the result links to its check page. "Open your saved copy" opens the saved file page only, not the cited page or passage, so US-26's "citations open the cited spot" is met at file level until rule 22 changes. Waiting shows the question, "On this laptop this can take a minute", and the elapsed time as text, with no spinner or made-up steps. Example tests (`tests/ui/ask.example.test.tsx`) cover the cited answer, the dates-differ link, retrieval-only, no-evidence, search-unavailable, error, and a course and page switch while a question waits; the real library with the route and the fake gateway runs in its own Node process (`tests/ui/ask-library.ts`) because happy-dom cannot load `node:sqlite`. No change to `store.ts` or `server.ts`. 610 tests pass; typecheck clean. Demo checked at 1440 px light and 375 px dark in every state; `gemma3:4b` is not installed here, so `qwen3:8b` stood in for one real answer. The README line now names Ask. Open points for Lawrence are in `code-summary.md`. Revised the same day after Iris reviewed the demo and three mockups (screen rule 23, and two motion exceptions in rule 21): one question box holds the course dropdown, the question and Ask at one width; the empty box types example questions made only from the course's own assignments and exams, and Tab fills one in while the box is empty; Enter asks, Shift+Enter is a new line, and Enter ending an input-method composition does nothing; results are grouped (the dates-differ line, one card with the question asked and the answer, one sources list with a row per file) with "Ask another question" after them; waiting shows three fading dots. The colours stay as approved; Iris called the navy and blue AI-looking, and a warmer palette for every screen is a separate decision. 615 tests pass; checked again at 1440 px light and 375 px dark with `qwen3:8b`.
- [x] **Step 11. Code summary and run note.** Add a Library UI section to `aidlc-docs/construction/u-01/code/code-summary.md` and one line to the library section of `README.md` saying to open `http://127.0.0.1:4310/` after `npm start`. Leave Lawrence's text in place. Done 2026-12-11: a "Library UI (M-02)" section at the end of `code-summary.md` (files and the rules they carry, the library changes Lawrence reviews, tests and checks, what is not built), and one line under "Library slice" in `README.md`. Lawrence's and Chloe's text is unchanged. The README line names Import, Inbox and Courses only, because the Ask screen waits for Step 10.

Steps 1 through 9 do not wait for anyone. Chloe's branch is merged, so Step 5 can edit `store.ts` and `jobs.ts`. Step 7a waits for Xiaolong's `searchCourse` and `fetchPassages`. Step 10 waits for Lawrence's Ask route.

## Hand-offs

| When | Direction | Signal |
| --- | --- | --- |
| Step 0 | Lawrence to Iris | Done. Questions 2, 3, and 7 confirmed on issue 14 at 2026-12-07T02:29:10Z. |
| Step 1 | Iris to team | Group chat note before `package.json` and `tsconfig.json` change. |
| Step 5 | Iris to Lawrence | Review of the `store.ts` and `jobs.ts` diff for `jobs.kind`. |
| Before Step 7a | Xiaolong to Iris | `searchCourse` and `fetchPassages` exported on `construction/01-functional-design`. |
| After Step 7a | Iris to Safi | `/hits` and `/passages` are on `construction/01-functional-design`. |
| Before Step 10 | Lawrence to Iris | His Ask route is on `construction/01-functional-design`. Done: PR 25 merged at 2026-12-11T16:11:23Z. |
| After Step 7 | Iris to Safi | The library page link the extension can open after a save. |
| When Chloe's routes exist | Chloe to Iris | Course facts, conflicts, and summaries routes are on `construction/01-functional-design`. The conflicts route is there already and moved into Step 7 on 2026-12-10; the summaries part of the addendum still waits. |

This branch merges into `construction/01-functional-design` one branch at a time, as agreed on issue 14. Build and Test is shared. Operations is not part of this plan.

## Checklist for this review

| Rule | Status | Note |
| --- | --- | --- |
| INFO5940-01 Workflow record | Compliant | Iris's answers and Lawrence's approval are in `audit.md`. Lawrence keeps `aidlc-state.md`. |
| INFO5940-02 Milestone stop | N/A | Inception milestone rule. |
| INFO5940-03 Team answers | Compliant | All eight `[Answer]:` tags are filled by Iris. Lawrence confirmed Questions 2, 3, and 7. |
| INFO5940-04 Local-first | Compliant | The page is served on `127.0.0.1` and calls no cloud service. |
| INFO5940-05 Code location, no secrets | Compliant | Code under `src/ui/`, `scripts/`, and `tests/ui/`. No keys. |
| INFO5940-06 Single-writer Inception gate | N/A | Inception rule. |
| INFO5940-07 Final project checklist | Compliant | The file list covers the screens in the approved design and the C-02 responsibilities named above. No file calls a model. The README trial, video, and peer evaluation belong to later reviews. |
| PBT-02 Round-trip | Compliant | Path ids, save bytes, and tag text (Step 4). |
| PBT-03 Invariants | Compliant | Honest job labels, total type detection, Ask isolation (Steps 4 and 9). |
| PBT-07 Generators | Compliant | Shared domain generators in `tests/ui/generators.ts`. |
| PBT-08 Shrinking and seed | Compliant | fast-check shrinking left on. Seed logged from `FAST_CHECK_SEED`. |
| PBT-09 Framework | Compliant | fast-check and Vitest, already in `package.json`. |
| Other PBT rules | Advisory | Partial mode. Screen layout has no PBT property. |


## Step 7 layout correction — full-height desktop side panel (2026-12-12)

Lawrence reported the right sidebar ending partway down the WRIT 1380 course page and directed a small fix in a separate PR ("small fix. go for it"). This is a defect correction under the already-approved Step 7 shared frame, screen rules 14 and 22, not a new feature or design gate. No change to layout content, colors, breakpoints, navigation, backend, dependencies or API. US-08 course browsing and existing course/document screen behavior remain unchanged.

- [x] Reproduce and inspect the shared `Page` grid in `src/ui/styles.css` and `src/ui/screens/Document.tsx`. Desktop `align-content: start` constrains the grid row to its content, so the existing rail's `min-height: 100%` fills only that row.
- [x] Correct only `src/ui/styles.css`: stretch the wide page row; retain start alignment on single-column pages and at the existing 60rem breakpoint, so the stacked panel follows the content without a gap.
- [x] Verify isolated layout in local Chromium with extracted shared frame declarations and equivalent Page markup. Old CSS reproduces a 336px rail in a 900px-high page. Corrected CSS passes 48 combinations: widths 1440, 1024, 961, 960, 800 and 375px; light/dark palette; short content, long main content, long rail content and single-page content. Check bottom alignment, stacked adjacency, single-column alignment and absence of horizontal overflow.
- [ ] Verify the actual built library UI on desktop and phone, run the repository test suite/typecheck, and obtain code review before merging. Direct GitHub checkout was blocked by DNS in this environment; browser checks are isolated layout evidence, not integrated React test results.

No new pure transformation or serialization contract; partial PBT is not applicable to this CSS-only correction. INFO5940 workflow record retained, no secrets, application code at root, no shared Build and Test advancement. Security and resiliency extensions are disabled per state.


The full-height rail correction above was integrated into consolidated UI PR #38 by merge commit `93c94a2e01019d220b17284a7e5f7ccdfbc8ed71`, preserving #40's original commit and audit history. #40 is closed as superseded. Iris assigned/requested to review #38; actual integrated UI checks remain pending.

Integrated check of the rail correction (2026-12-13, Iris, scratch worktree at the PR #38 head after `npm ci`, real library): at 1440 × 900 the right panel is 900 px tall on a short course page and grows with 2,400 px of added main content; at 375 px it stacks directly under the content at content height with no horizontal overflow. Typecheck, the full test suite and both builds pass after the PR #38 review fixes. Lawrence's integration review is still pending before merging.

## Step 12 — UI polish after the PR #38 review (proposed 2026-12-13, awaiting Iris's approval)

Iris decided to stay on the UI: finish polishing it in PR #38, and hand capture and backend issues to their owners as one list for review. This addendum changes only Iris's screens (`src/ui/`, `tests/ui/`). It adds no route, no library change, no dependency and no extension logic. Each item comes from Iris's own use of the real library and extension on 2026-12-13, or from the screen sweep that followed (Import, Inbox, Courses, course and file pages at 1440 px light and 375 px dark).

- [ ] **12a. "Imported before" on the Import page.** Below the drop area, list files imported from this computer, newest first. Each row shows the file name, where it went (the course, with its colour, or "Inbox"), the day it was first saved, and a link to its file page. Built from routes that already exist (`GET /inbox`, `GET /courses/:courseId/documents`), keeping documents with a `local` place. At most 20 rows show at first, with "Show all" after that. If the library is off, the list says the library isn't answering, as the rest of the page does. This history comes from the library, so it survives a reload, unlike the current results list for one visit. Example tests: rows for an inbox import and a course import in that order; a web save is not listed; empty state.
- [ ] **12b. Plain text-read messages.** The job panels (inbox details, file page) show the extractor's message as written, for example "45 embedded files were not read: https://…, https://… and 42 more." Show "Ready to search. 45 images or files inside this page weren't read." instead, with the addresses behind a closed "Show which" line. Any message that does not match this pattern is shown unchanged (screen rule 2: never claim more than the job says). Example and property tests: the count is kept for any N; other messages pass through unchanged.
- [ ] **12c. One name for "no course".** The Import page says "Inbox (no course)" and the popup says "Inbox (choose a course later)". Use "Inbox (choose a course later)" in the Import "Add to" picker and in the details form's course picker, so every screen names it the same way. Tests that read the old wording are updated.
- [ ] **12d. Checks and records.** Run `npm run typecheck`, `npm test`, `npm run build:ui` and `npm run build:extension`; check in the real library at 1440 px light and 375 px dark; update screen rules 12 and 13 in `frontend-components.md`, this plan, `code-summary.md` and `audit.md`. Commit locally; push only with Iris's approval.

Not in this step, and why: deleting from the inbox needs a library route (Lawrence). Readable names for saved web pages need the page title stored at save (backend). Showing the saved day in local time needs the library to record the local day: `server.ts` uses `new Date().toISOString().slice(0, 10)`, a UTC day, so a save at 19:00 EST shows the next day. These are listed for the owners below.

### For the owners to review together (no change in PR #38)

| Owner | Issue | Seen |
| --- | --- | --- |
| Safi | `findEmbeds` lists one Canvas file twice: the page link `/files/<id>` is not recognised as the page itself because the page address keeps `module_item_id`, and `/files/<id>/download` is a second address for the same file. Prefer the download address and drop "Download " from its label. | Canvas file page |
| Safi | Every `iframe[src]` is a candidate, so Canvas's PDF viewer frame (`canvadoc_session`) and hidden helper frame (`post_message_forwarding`) are listed. Skip viewer, hidden and zero-size frames. | Canvas file and discussion pages |
| Safi | The popup no longer offers other-site items as checkboxes (they are never downloaded), so a ticked one no longer logs a `blocked embed` save in the library. Confirm, and confirm capture acceptance (Step 8). | Popup review |
| Lawrence | No way to remove a file from the inbox. Needs a route (for example "remove from library" or "dismiss") before the inbox can offer it. | Inbox |
| Lawrence | Saved days are UTC: `server.ts` records `new Date().toISOString().slice(0, 10)`, so a save at 19:00 EST on Dec 12 shows "Saved Dec 13". | Ask sources, Inbox, file page |
| Lawrence or Chloe | Saved web pages have no readable name. The page's `<title>` is not stored, so lists show the address (for example a Canvas discussion shows as `canvas.cornell.edu/courses/87794/discussion_topics/1124595`). Storing the page title at save would let the screens show it. | Inbox, course pages |
| Lawrence | Ask (PR #32 harness, with `qwen3:8b` standing in for `gemma3:4b`) answers specific questions with citations but returns "Not from a file" for general ones such as "When is the final exam?" in one- and two-course scopes. | Ask |
| Lawrence | PR #38 adds two lines to `aidlc-state.md`, while issue 29 says each branch leaves that file until its merge. | PR #38 diff |

