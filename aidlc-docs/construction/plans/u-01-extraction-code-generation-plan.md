# U-01 Extraction and Knowledge Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Owner:** Chloe (M-05 Extraction, M-07 Knowledge; C-06, C-09, C-10)
**Status:** Draft for team review. No code is written until this plan is approved and the approval is recorded in `aidlc-docs/audit.md`.
**Branch:** `chloe/extraction`, started from `construction/01-functional-design` (pull request 15). Not from `main`, and not from `lawrence/metadata-ask`.

This plan builds text extraction, filing suggestions, course facts, and summaries. It plugs into the extraction handoff in `src/library/jobs.ts`. It does not change the save, version, course-gate, or loopback rules that Lawrence's twelve steps built. It does not build the model gateway, the word index, search, or Ask.

## What this plan starts from

| Source                                                     | What it gives this plan                                                                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `construction/01-functional-design` at `2b89666`           | Lawrence's library. `TextExtractor` and `ExtractionDraft` in `jobs.ts`, and `extractionNotConnected` in `main.ts`. 21 tests pass and the type check passes.   |
| `lawrence/metadata-ask` at `4a34453`, not merged yet       | Adds `unsupported` to `TextReadStatus` in `domain.ts` and handles it in `jobs.ts`. This plan uses that status once the branch is merged.                     |
| `u-01-metadata-ask-code-generation-plan.md` (approved 2026-12-05, on `lawrence/metadata-ask`) | The job-status table for `success`, `partial`, `failed`, and `unsupported`. The authority note is a student label, not authority. Ask waits for this plan's text read and cites only retrieved passages. US-23 job status and the US-25 no-model test are Lawrence's, so this plan builds only the extractor and the rule-based fact path. |
| The prototype (`safi/prototype-improvements`, `3de5464`)   | Reference only. Its extractor used `pdfjs-dist` for PDF pages and `linkedom` for HTML. Its deadline finder and conflict check were rule-based, with no model. |
| `aidlc-docs/inception/application-design/components.md`    | C-06, C-09, and C-10 responsibilities and failure boundaries.                                                                                                |
| `aidlc-docs/construction/u-01/functional-design/`          | Rules 15–18 (extraction after the save, two tries, retry, latest successful read) and rules 19–22 (course boundary).                                          |

The prototype is outside the AI-DLC record, as `aidlc-state.md` says. Its code is not copied. Generation may read it as an example, and the plan names what it borrows.

A local check on 2026-12-05 with Node 22 confirmed that `pdfjs-dist` returns page text with page numbers and returns empty text for a page with no text layer, and that `linkedom` drops `<script>` content. The macOS Vision and PDFKit helper in the prototype is not carried over. It works only on a Mac, and OCR is post-MVP.

## Where the code goes

| Path                                 | Purpose                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/library/extraction/types.ts`    | Extraction outcome, passage, and location types. A location is a character range or a PDF page.                                     |
| `src/library/extraction/detect.ts`   | Picks a reader from the leading bytes: PDF, HTML, plain text, or unsupported. The file name does not decide this.                    |
| `src/library/extraction/text.ts`     | Plain-text reader. Checks UTF-8 and reports unreadable bytes.                                                                        |
| `src/library/extraction/html.ts`     | HTML reader with `linkedom`. Keeps visible text and drops scripts, styles, and forms. Embedded files are reported, not fetched.        |
| `src/library/extraction/pdf.ts`      | PDF reader with `pdfjs-dist`. One segment per page. A page without a text layer is reported as an omission (see open question 2). No OCR. |
| `src/library/extraction/passages.ts` | Splits a successful read into quotable passages with their locations.                                                                |
| `src/library/extraction/extractor.ts`| Implements `TextExtractor` from `jobs.ts`. Runs the chosen reader and returns an honest outcome.                                     |
| `src/library/knowledge/claims.ts`    | C-10. Course facts for deadlines, exam logistics, and assignment instructions, each tied to a passage. Model path plus a no-model rule path. |
| `src/library/knowledge/precedence.ts`| C-10. Pure, read-only view: which claim applies, or which claims stay an open conflict.                                              |
| `src/library/knowledge/summaries.ts` | C-09. Document summary drafts, each linked to the passages it used.                                                                  |
| `src/library/knowledge/filing.ts`    | C-09. Suggests a course only from the student's existing courses. Low confidence or no model means manual filing.                    |
| `tests/library/extraction/`          | Example tests with small fixture files, and separate property tests.                                                                 |
| `tests/library/knowledge/`           | Example tests and separate property tests. Tests use a fake model.                                                                   |

`pdfjs-dist` and `linkedom` are added as dependencies in `package.json`. No other dependency is added. Knowledge modules return drafts. They do not write to the database themselves. The store and the job runner, which Lawrence owns, persist what they return.

## Stories this plan covers

| Story                                     | What this plan builds                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| US-04 Native searchable extraction        | Text, HTML, and PDF readers, passages, and locations. Xiaolong's word index reads the latest successful text read.         |
| US-02, US-03 (extraction side)            | Imported PDFs, local files, and selected embeds are read after the save. Capture itself is Safi's.                         |
| US-07 Equations and diagrams              | The original stays viewable. Regions that cannot be read as text are reported, not described by a model.                  |
| US-05, US-06                              | Post-MVP. Scans, images, audio, and video return `unsupported` with a plain reason. No OCR or transcription.               |
| US-23 Honest processing (extraction part) | `success`, `partial`, `failed`, and `unsupported` outcomes with a reason the library screen can show.                      |
| US-16 Sourced course facts                | Deadline, exam, and instruction facts drafted by the local model and tied to a passage, with a rule-based path without a model. |
| US-17, US-18                              | The precedence view: a claim-scoped authoritative update, or an unresolved conflict with both sources.                     |
| US-15, US-20 (view part)                  | The pure precedence and conflict view that search and Ask call. Result screens are Iris's. Search is Xiaolong's.           |
| US-11 Summaries (document level)          | Source-linked document summaries. Only the changed document's summary is rebuilt.                                          |
| US-09 Uncertain classification            | Filing suggestions inside known courses, with manual filing always available.                                              |
| US-14, US-11 topic and course summaries   | Stretch. Built only if Steps 1–11 are done by 2026-12-12. Otherwise recorded in Build and Test as not built.                |

## Rules this plan follows

These come from the approved Inception design (C-06, C-09, C-10) and the U-01 business rules. Step 0 writes any that are missing into the functional-design folder.

1. Extraction runs in the library after the save returns (rule 15). Two tries, then a visible failure, are already handled by `jobs.ts` (rule 16).
2. The latest successful text read is the searchable one. A partial or failed read is not searchable (rule 18).
3. A reader that cannot handle a format says so. Generated text never replaces the source's pixels or words.
4. A course fact cites a passage that exists. A model draft that cites a missing passage, or gives a date not in that passage, is rejected.
5. Similar wording alone does not merge claims or settle authority. Capture time alone does not settle precedence. A student note does not override an instructor instruction.
6. An update affects only the claim it is about. A new assignment deadline does not erase the other syllabus facts.
7. A summary is a derived draft. It cites passages and never replaces them. A failed summary leaves the file and word search usable.
8. A filing suggestion names only a course the student already has. A course name taken from the source does not create a course.
9. Claims, summaries, and suggestions stay inside one course. Unfiled files get no summaries or claims.
10. The authority note on a document is a student label (Lawrence's metadata plan). The precedence view does not treat it as instructor authority.
11. A course move through Lawrence's metadata route marks the moved document's facts and summary for rebuilding in the new course, and removes them from the old course's view.

## Model check

Extraction (Steps 1–6) and the precedence view (Step 7) do not call a model. Course facts, summaries, and filing suggestions call the local model (`gemma3:4b`, the team's candidate) only through Xiaolong's gateway. Until Gate 2, they use a "model not connected" stub and a fake model in tests. Without the model, course facts come from the rule-based path, filing is manual, and no summaries are drafted (US-25).

The demo needs the model to do visible work. Course facts with conflicts, and document summaries, are this module's model features, so they come before filing suggestions and the stretch items. Chloe installs Ollama and pulls `gemma3:4b` before Step 8, so Step 11 can test against the real model.

## Generation steps

All code is generated by the coding agent with the AI-DLC rules loaded, one step at a time, and each step is checked off here when done. No file is edited by hand. A problem found later is fixed in the design document first and then regenerated.

- [ ] **Step 0. Record and rules.** Log this plan, the team's approval, and any requested changes in `aidlc-docs/audit.md`. Add the extraction-outcome and claim-precedence rules above to `aidlc-docs/construction/u-01/functional-design/business-rules.md` as a new section.
- [ ] **Step 1. Extraction types and format detection.** Write `types.ts` and `detect.ts`, with example tests. Add `pdfjs-dist` and `linkedom` to `package.json`.
- [ ] **Step 2. Text and HTML readers.** Write `text.ts` and `html.ts`, with fixture tests, including empty, binary, and script-only inputs.
- [ ] **Step 3. PDF reader.** Write `pdf.ts`. Fixtures cover a text PDF, a PDF with one page that has no text layer (that page reported, status per open question 2), a page that fails to parse (`partial`), and a damaged file (`failed`).
- [ ] **Step 4. Passages.** Write `passages.ts`. Every passage points back into the read by character range or page.
- [ ] **Step 5. Extraction property tests.** Write `tests/library/extraction/extraction.property.test.ts` with fast-check. Cover: passages joined in order reproduce the read text; every passage location lies inside the read; the reader never throws on random bytes and returns one of the four outcomes; reading the same bytes twice gives the same result. Log the seed.
- [ ] **Step 6. Connect the extractor.** Implement `TextExtractor` in `extractor.ts`, and pass it to `createJobRunner` in `src/library/main.ts` in place of `extractionNotConnected`. Add an example test: a saved PDF ends with a successful text read. Run the full `npm test`. **Gate 1:** tell Xiaolong on issue 14, with the commit hash.
- [ ] **Step 7. Precedence view.** Write `precedence.ts` with tests. It is pure and needs no model, so it does not wait for Gate 2. Property tests cover: claims from another course never appear; an instructor update replaces only the matching claim; claims without an established basis stay a conflict with both sources; the result does not depend on input order.
- [ ] **Step 8. Course facts.** Write `claims.ts`. The rule-based path finds deadline sentences with a date and a subject, like the prototype's. The model path asks the gateway for structured facts and checks each against its passage (rule 4). Tests use a fake model, including one that returns a wrong date.
- [ ] **Step 9. Document summaries.** Write `summaries.ts`. Changing a document marks only its summary for rebuilding. Tests use a fake model.
- [ ] **Step 10. Filing suggestions.** Write `filing.ts`. Example tests check that a suggestion outside the student's courses is rejected and that no model means manual filing.
- [ ] **Step 11. Gate 2, then the real model.** When Xiaolong reports that the gateway can be called, replace the stubs in Steps 8–10 with his gateway. Run one smoke test with `gemma3:4b` on a sample syllabus and an announcement that moves a deadline. Record what it returned, including wrong answers.
- [ ] **Step 12. Stretch, only if time allows.** Typed relations between claims (US-14), and topic and course summaries (US-11).
- [ ] **Step 13. Code summary.** Add an extraction and knowledge section to `aidlc-docs/construction/u-01/code/code-summary.md`. Leave Lawrence's section in place.

## Hand-offs

| Gate   | Direction         | Signal                                                                                         |
| ------ | ----------------- | ---------------------------------------------------------------------------------------------- |
| Gate 1 | Chloe to Xiaolong | After Step 6: a saved file has a successful text read with passages.                           |
| Gate 2 | Xiaolong to Chloe | The model gateway can be called. Step 11 starts then.                                          |
| —      | Chloe to Lawrence | After Step 6: his Ask route (his Step 7) can start, since it waits for a successful text read. After Steps 7–8: Ask can show course facts and conflicts. |
| —      | Chloe to Iris     | After Steps 6–9: the screens can show extraction status, course facts, conflicts, and summaries. |

This branch merges into `construction/01-functional-design` one branch at a time, as agreed on issue 14. Build and Test is shared. Operations is not part of this plan.

## Open questions for the team

1. **Passages in the store.** `ExtractionDraft` holds `status`, `text`, and `reason` only, and `text_reads` stores a body with no passages or locations. This is still true on `lawrence/metadata-ask`. Page-level citations need either an optional `passages` field on the draft plus a `passages` table, or a rule that passages are rebuilt from the body, which loses PDF page numbers. Lawrence owns `store.ts`. Who makes this change, and before which step?
2. **A PDF with some pages that have no text.** In Lawrence's job-status table, `partial` ends as a failed job, and rule 18 makes a partial read unsearchable. If a PDF with one scanned figure page is `partial`, the whole syllabus becomes unsearchable. This plan proposes: the read is `success` when every page parsed, and pages without a text layer are listed as omissions in the reason. `partial` is kept for a read that broke partway. Does the team agree? The answer goes into `business-rules.md` in Step 0.
3. **Where drafts are stored.** Course facts and summaries need tables. The design says the coordinator persists drafts. Lawrence, is that in your later plan, or should this branch add the tables to `store.ts` under your review?
4. **Gateway shape.** Xiaolong, Steps 8–11 assume a call that takes a prompt plus passages and returns structured JSON or an "unavailable" result. Does that match your plan?
5. **The `unsupported` status.** It is on `lawrence/metadata-ask` but not yet on `construction/01-functional-design`. Until that branch is merged, this plan sends `unsupported` as `failed` with a reason.

## Checklist for this review

- Files stay under `src/library/extraction/`, `src/library/knowledge/`, and `tests/library/`, apart from one line in `main.ts` (Step 6) and two dependencies in `package.json` (Step 1).
- Extraction and the precedence view do not call a model.
- No knowledge module writes to the database directly.
- Course scope holds for facts, summaries, suggestions, and the precedence view.
- Post-MVP formats are reported as unsupported, not faked.
- The model features this module adds can be shown in the demo, and the product still works without the model.
