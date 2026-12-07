# U-01 Library Screens Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Owner:** Iris (M-02 Library UI; C-02)
**Status:** Draft for team review. Iris answered all eight questions in [u-01-library-screens-questions.md](u-01-library-screens-questions.md) on 2026-12-07. Lawrence still has to confirm Questions 2, 3, and 7, because they touch his files. No code is written until the team approves this plan and the approval is recorded in `aidlc-docs/audit.md`.
**Branch:** `iris/library-screens`, started from `construction/01-functional-design` at `2b89666` (pull request 15). Step 0 updates it from that branch at `f52b861`, which includes pull request 16. Not from `main`, and not from `lawrence/metadata-ask`.

This plan builds the library page that the student opens in the browser at `http://127.0.0.1:4310/`. The page is React, bundled by esbuild (Question 1). It only calls the library's routes. It does not open the database, does not read `data/`, and does not call a model. It does not change the save, version, course-gate, or job rules from Lawrence's work.

## Answers this plan follows

| Question | Answer | What it means here |
| --- | --- | --- |
| 1. How the screens reach the browser | B | React screens in `.tsx` files. esbuild bundles them into `dist/ui/`. The build runs inside `npm start`. |
| 2. Who adds the page route | A, Lawrence to confirm | Iris writes `src/ui/serve.ts`. `server.ts` gets one call to it, added by Lawrence or by Iris after he agrees in the group chat. |
| 3. Job status per document | D, Lawrence to confirm | Lawrence adds the latest job of each job kind to every document in `GET /inbox` and the course document read. One request fills a row, and new job kinds from Chloe and Xiaolong appear without another change. |
| 4. Remembering a local file | A | Chrome's file picker. The page keeps the file handle and a random `importIdentity` in IndexedDB. Re-import uses the same identity. A dropped file is a new identity. |
| 5. Which screens | A | Import, inbox, job status, course reading, the same-document notice, filing and metadata correction, and Ask. |
| 6. Testing | A | Vitest and fast-check for pure modules. `happy-dom` and `@testing-library/react` for screen example tests. A manual click-through in Build and Test. |
| 7. The Split button | A, Lawrence to confirm | Notices and flags are shown. Split is disabled with "Not available yet" until a split route exists. |
| 8. Showing an original | A | The page reads the first bytes and shows PDF, sandboxed HTML, or text. Anything else downloads. |

**Later addendum, not part of these steps (Question 5):** the course facts, conflicts, relations, and summaries screens (US-11, US-14, US-16, US-17, US-18) are added to this plan as a short addendum after Chloe's routes for them are on `construction/01-functional-design`. That addendum is approved before its code is written.

## What this plan starts from

| Source | What it gives this plan |
| --- | --- |
| `construction/01-functional-design` at `f52b861` | Routes in `src/library/server.ts`: `POST /saves`, `POST /documents/:d/metadata`, `GET /inbox`, `GET /courses`, `GET /courses/:c/documents/:d`, `.../history`, `.../original?version=`, `GET /courses/:c/search?q=`, `GET /jobs/:j`, `POST /jobs/:j/retry`. Document metadata with `revision`, the 409 conflict body, course moves, and the `unsupported` job status. No route serves a page. Documents do not carry their jobs yet. |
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
| `src/ui/styles.css` | Page styles. |
| `src/ui/main.tsx` | Mounts the React app and the navigation: Import, Inbox, Courses, Ask. |
| `src/ui/serve.ts` | Answers `GET /` and `GET /ui/...` from a fixed list of built files in `dist/ui/`. Any other path gets 404. |
| `src/ui/api.ts` | One typed function per library route. Builds paths with encoded ids and sends saves as base64. |
| `src/ui/view.ts` | Pure display rules: job labels, date labels, original-type detection, tag text. |
| `src/ui/import-memory.ts` | Remembers picked local files and their `importIdentity` in IndexedDB. |
| `src/ui/ask-state.ts` | Pure per-course Ask state: draft, pending request id, result, error. |
| `src/ui/screens/Import.tsx` | US-02 import screen. |
| `src/ui/screens/Inbox.tsx` | Unfiled inbox, with job status and the Filing button. |
| `src/ui/screens/Course.tsx` | Course list, course documents, and word search inside one course. |
| `src/ui/screens/Document.tsx` | Document details, versions, original viewer, notices, job status, and retry. |
| `src/ui/screens/Metadata.tsx` | Filing and metadata correction form. |
| `src/ui/screens/Ask.tsx` | Course Ask screen. |
| `scripts/build-ui.ts` | esbuild bundle of `src/ui/main.tsx` into `dist/ui/`, plus `index.html` and `styles.css`. |
| `tests/ui/generators.ts` | Shared fast-check generators for UI tests. |
| `tests/ui/*.example.test.ts(x)` | Example tests. Screen tests run in `happy-dom`. |
| `tests/ui/*.property.test.ts` | Property tests, in separate files. |

Shared files this plan changes, each announced in the group chat first:

- `src/library/server.ts`: one call to `src/ui/serve.ts` (Question 2).
- `package.json`: `react` and `react-dom`; dev dependencies `esbuild`, `@types/react`, `@types/react-dom`, `happy-dom`, and `@testing-library/react`; a `build:ui` script that `npm start` runs first. Xiaolong and Chloe also add packages, so the lockfile is regenerated with npm when the branches merge.
- `tsconfig.json`: the JSX setting for React. This is Lawrence's file.

`dist/` is already gitignored. Every button, input, link, and form has a stable `data-testid` named `{screen}-{element}-{role}`, for example `inbox-retry-button` or `metadata-title-input`.

## Stories this plan covers

| Story | What this plan builds |
| --- | --- |
| US-02 Import a local document | The import screen. Each picked file is sent to `POST /saves` with its remembered `importIdentity` and an optional course. An empty or unreadable file shows the library's reason. |
| US-08 Separate courses (screen part) | Course screens read one course at a time. A not-found read shows "Not in this course" and says nothing else about the file. |
| US-09 Review uncertain filing (screen part) | The inbox lists unfiled files. Filing is manual through the metadata route. Chloe's suggestions are shown in the addendum. |
| US-10 Correct metadata (screen part) | The form sends all five fields with `expectedRevision`. A 409 reloads the latest values and tells the student. |
| US-12 Inspect source and capture details | First-saved and last-confirmed dates, labelled separately. An unknown date says unknown. |
| US-13, US-15 History (screen part) | Version list with the current version marked, and the original of any version. |
| US-23 Recover processing gaps (screen part) | Each job kind's status with honest labels for `pending`, `succeeded`, `failed`, and `unsupported`, the reason, and a Retry button that can be pressed any number of times. |
| US-25 Operate without a model | Every screen except Ask works with no model installed. |
| US-26 Ask (screen part) | Per-course question draft, pending state, result, and error. Citations open the cited spot. Retrieval-only and insufficient-evidence results are labelled. Waits for Lawrence's Ask route. |
| US-07 Equations and diagrams (viewing) | The original viewer shows the saved PDF or page as it was saved. |

## Screen rules this plan adds

`frontend-components.md` does not cover these yet. Step 0 adds them there as a new section.

1. The import screen shows one result row per file. A file that stored nothing shows the reason and is not listed in the inbox.
2. A job label never says done unless that job's status is `succeeded`. `pending` says "Waiting". `failed` and `unsupported` show the library's reason and Retry.
3. First saved and last confirmed are shown as two labelled dates. A capture date is not shown as proof that the course website still says the same thing.
4. The metadata form sends every field every time. A 409 does not overwrite the newer edit. The form reloads it and says so.
5. A course screen shows only what that course's routes return. A 404 shows "Not in this course".
6. Ask keeps the draft, pending request, result, and error per course while the student moves between screens. A response is applied only if its course and request id match that course's latest request. A question in course A never changes course B. A page reload clears Ask; nothing about Ask is saved.
7. The Ask screen does not offer save, edit, retry, or file actions inside an answer.
8. An original shown as HTML is in a sandboxed frame with scripts off.
9. A same-document notice shows a disabled Split button with "Not available yet" until a split route exists.

## Model check

No file in this plan calls Ollama or any other model. The Ask screen calls `POST /courses/:c/ask` only, and that route is Lawrence's. With no model, the screen shows the route's retrieval-only or error result as the route labels it.

## Generation steps

All code is generated by the coding agent with the AI-DLC rules loaded, one step at a time, and each step is checked off here when done. A problem found later is fixed in this plan or the design first and then regenerated.

- [ ] **Step 0. Record, branch update, and rules.** Log the team's approval in `aidlc-docs/audit.md`. Update `iris/library-screens` from `construction/01-functional-design` at `f52b861` or later. Add the screen rules above to `aidlc-docs/construction/u-01/functional-design/frontend-components.md` as a new section. Ask Lawrence for the `server.ts` call (Question 2), the per-kind job fields (Question 3), and the `tsconfig.json` JSX setting.
- [ ] **Step 1. React setup and serving.** Add the packages and the `build:ui` script. Write `scripts/build-ui.ts`, `index.html`, `styles.css`, `main.tsx`, and `serve.ts`. Add the `server.ts` call once Lawrence agrees. Example tests: `GET /` returns the page; a built bundle file is served; `GET /ui/../store.ts`, `GET /ui/../../data/library.sqlite`, and any unlisted file return 404.
- [ ] **Step 2. Route client.** Write `api.ts`. Example tests start the library on a test port, as `server.example.test.ts` does, and call each route through `api.ts`, including a read for another course that returns not found and a metadata edit that returns 409.
- [ ] **Step 3. Display rules.** Write `view.ts` with example tests for each job status, each date case, and the four original kinds.
- [ ] **Step 4. Property tests for the pure parts.** Write `tests/ui/generators.ts` and `tests/ui/view.property.test.ts`. Generators draw course ids, document ids with slashes, spaces, and non-ASCII text, file bytes, tag lists, and job records with every status and kind. Cover: a route path built by `api.ts` and matched by the server's pattern gives back the same ids (round-trip); bytes encoded for a save and decoded the way the server decodes them are unchanged (round-trip); tag text formatted and parsed again gives the same tags (round-trip); no job status other than `succeeded` gets a done label (invariant); type detection never throws and returns one of the four kinds (invariant). Log the fast-check seed, read from `FAST_CHECK_SEED` as the library tests do.
- [ ] **Step 5. Inbox and job status.** Starts when Lawrence's per-kind job fields (Question 3) are on `construction/01-functional-design`. Write `Inbox.tsx` and the job part of `Document.tsx`, with `happy-dom` example tests, including a failed job, an `unsupported` job, and Retry.
- [ ] **Step 6. Import.** Write `Import.tsx` and `import-memory.ts`. Example tests: a picked file is saved with its remembered identity; picking the same file again with changed bytes uses the same identity; a dropped file gets a new identity; an empty file shows the library's reason.
- [ ] **Step 7. Course reading.** Write `Course.tsx` and the rest of `Document.tsx`: course list, documents, word search, versions, original viewer, and notices with the disabled Split button. Example tests cover another course's document showing "Not in this course" and each original kind.
- [ ] **Step 8. Filing and metadata.** Write `Metadata.tsx`. Example tests: filing an inbox file into a course; a stale edit gets 409 and the form shows the newer values; moving a document back to the inbox clears the folder.
- [ ] **Step 9. Ask state.** Write `ask-state.ts` with example tests and `tests/ui/ask-state.property.test.ts`. The property test runs random sequences of ask, switch course, response, error, and late response, and checks after every step: a response whose course or request id does not match that course's latest request changes nothing; course B's entry never changes from a course A event; the draft survives switching courses. Log the seed.
- [ ] **Step 10. Ask screen.** Starts when Lawrence's Ask route is on `construction/01-functional-design`. Write `Ask.tsx` on `ask-state.ts`. Example tests use the real route with Xiaolong's `fakeGateway`: a cited answer, retrieval-only, insufficient evidence, an error, and a course switch while a question is pending.
- [ ] **Step 11. Code summary and run note.** Add a Library UI section to `aidlc-docs/construction/u-01/code/code-summary.md` and one line to the library section of `README.md` saying to open `http://127.0.0.1:4310/` after `npm start`. Leave Lawrence's text in place.

Steps 2, 3, 4, 6, 8, and 9 do not wait for anyone after approval. Step 1 waits for Lawrence's answer on the `server.ts` call. Step 5 waits for the per-kind job fields. Step 10 waits for the Ask route.

## Hand-offs

| When | Direction | Signal |
| --- | --- | --- |
| Step 0 | Iris to Lawrence | Confirm Questions 2, 3, and 7. The `server.ts` call, the per-kind job fields, and the `tsconfig.json` JSX setting. |
| Before Step 5 | Lawrence to Iris | The per-kind job fields are on `construction/01-functional-design`. |
| Before Step 10 | Lawrence to Iris | His Ask route is on `construction/01-functional-design`. |
| After Step 7 | Iris to Safi | The library page link the extension can open after a save. |
| When Chloe's routes exist | Chloe to Iris | Course facts, conflicts, and summaries routes are on `construction/01-functional-design`. The addendum starts. |

This branch merges into `construction/01-functional-design` one branch at a time, as agreed on issue 14. Build and Test is shared. Operations is not part of this plan.

## Checklist for this review

| Rule | Status | Note |
| --- | --- | --- |
| INFO5940-01 Workflow record | Pending | Iris's answers are in `audit.md`. Step 0 records the approval. Lawrence keeps `aidlc-state.md`. |
| INFO5940-02 Milestone stop | N/A | Inception milestone rule. |
| INFO5940-03 Team answers | Compliant | All eight `[Answer]:` tags are filled by Iris. Questions 2, 3, and 7 still need Lawrence's confirmation before the steps that depend on them. |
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
