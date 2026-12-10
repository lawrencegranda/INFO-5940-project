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
