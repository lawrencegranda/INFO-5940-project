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
- Ask finds passages with the course's word search, which needs every word of the question in the file. A question such as "When is Assignment 2 due?" finds nothing unless the file also has "when" and "is"; "Assignment 2 due" works. That is the search (Xiaolong's) and the Ask route (Lawrence's), not the page.
- The Split button on a same-document notice stays disabled until a split route exists (rule 9).
- Name search on the files page matches part of a word in any script ("期中" finds "期中复习.txt"). Text search through `/hits` is the library's word index, which reads a run of Chinese or Japanese characters with no spaces as one word, so "期中" does not find "期中复习在周四" in a file's text. That is for the index (Xiaolong's), not the page.
- Course colours and the theme are kept per browser, not in the library.
- Exam places appear only when facts come from the model; the rule path does not find them.
