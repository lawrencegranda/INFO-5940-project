# U-01 Extraction and Knowledge Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Owner:** Chloe (M-05 Extraction, M-07 Knowledge; C-06, C-09, C-10)
**Status:** Approved on 2026-12-07 (Lawrence, Xiaolong; recorded in `aidlc-docs/audit.md`). Code Generation Part 2 in progress.
**Branch:** `chloe/extraction`, started from `construction/01-functional-design` and updated from it after pull request 16 merged (`f52b861`). Not from `main`, and not from `lawrence/metadata-ask`.
**Review answers:** `aidlc-docs/construction/plans/u-01-extraction-review-questions.md` (Lawrence, 2026-12-06). Question 4 was answered by Xiaolong on issue 14 on 2026-12-06.

This plan builds text extraction, filing suggestions, course facts, and summaries. It plugs into the extraction handoff in `src/library/jobs.ts` and fills the passage list that Lawrence's store saves. It does not change the save, version, course-gate, metadata, or loopback rules that Lawrence built. It does not build the model gateway, the word index, search, or Ask.

## What this plan starts from

| Source                                                                  | What it gives this plan                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `construction/01-functional-design` at `f52b861` (pull request 16)      | Lawrence's library, metadata edits, and passage storage. `ExtractionDraft` in `jobs.ts` has `status`, `text`, `reason`, and an optional `passages` list. `PassageDraft` in `domain.ts` is `{ text, location }`, where a location is `{ kind: "range", start, end }` or `{ kind: "page", page }`. `TextReadStatus` includes `unsupported`. 28 tests pass, 2 are todo, and the type check passes. |
| `u-01-passages-code-generation-plan.md`                                 | A successful read is stored as passages only. The searchable text is the passages joined in order. A page with no text layer is an omission in the reason, not a passage. A partial read's passages are stored and not searchable. Failed and unsupported reads have none. |
| `u-01-metadata-ask-code-generation-plan.md`                             | The job-status table. The authority note is a student label, not authority. Ask waits for this plan's text read and cites only retrieved passages. US-23 job status and the US-25 no-model test are Lawrence's.                                         |
| `u-01-extraction-review-questions.md`                                   | Lawrence's answers to this plan's questions 1, 2, 3, 5, and 6. See "Decisions" below.                                                                                                                                                                   |
| The prototype (`safi/prototype-improvements`, `3de5464`)                | Reference only. Its extractor used `pdfjs-dist` for PDF pages and `linkedom` for HTML. Its deadline finder and conflict check were rule-based, with no model.                                                                                           |
| `aidlc-docs/inception/application-design/components.md`                 | C-06, C-09, and C-10 responsibilities and failure boundaries.                                                                                                                                                                                            |
| `aidlc-docs/construction/u-01/functional-design/`                       | Rules 15–18 (extraction after the save, two tries, retry, latest successful read) and rules 19–22 (course boundary).                                                                                                                                     |

The prototype is outside the AI-DLC record, as `aidlc-state.md` says. Its code is not copied. Generation may read it as an example, and the plan names what it borrows.

A local check on 2026-12-05 with Node 22 confirmed that `pdfjs-dist` returns page text with page numbers and returns empty text for a page with no text layer, and that `linkedom` drops `<script>` content. The macOS Vision and PDFKit helper in the prototype is not carried over. It works only on a Mac, and OCR is post-MVP.

## Decisions

From Lawrence's review answers on 2026-12-06, and Xiaolong's answer to question 4 on issue 14 the same day:

| Question                         | Decision                                                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Passages in the store         | B. A successful read is stored as passages, each with a page or a character range. The reader fills the list when the read finishes. Lawrence's store saves it. The table is on the shared branch.        |
| 2. A PDF with pages without text | A. If every page parsed, the read is `success` and stays searchable. Pages without a text layer are listed as omissions in the reason. `partial` means the read stopped before the end, and it is not searchable. |
| 3. Fact and summary tables       | A. Chloe adds the tables in `src/library/store.ts` on this branch. Lawrence reviews that diff before it merges.                                                                                           |
| 4. Gateway shape                 | Yes, from Xiaolong. `ModelGateway.generate(req)` takes a scope (`{ kind: "course", courseId }` for facts and summaries, `{ kind: "unfiled", itemId }` for filing), a prompt, passages with `passageId`, `text`, and `location`, and a JSON Schema. It never throws. It returns `ok` with data and the model name, `unavailable` (Ollama off, model missing, timeout), or `invalid_output` (the answer does not match the schema). The gateway checks only the JSON shape. Checking facts against passages stays in `claims.ts`, and limiting suggestions to existing courses stays in `filing.ts`. Xiaolong's Step 1 exports the interface and a `fakeGateway`. |
| 5. `audit.md`                    | B. Chloe appends `audit.md` on `chloe/extraction`. At merge, both branches' entries are kept and ordered by timestamp.                                                                                    |
| 6. `unsupported`                 | A. Merged with pull request 16, so the reader returns `unsupported` directly.                                                                                                                             |

## Where the code goes

| Path                                  | Purpose                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/library/extraction/types.ts`     | Reader result and omission types. Passages reuse `PassageDraft` and `PassageLocation` from `domain.ts`; they are not redefined.                               |
| `src/library/extraction/detect.ts`    | Picks a reader from the leading bytes: PDF, HTML, plain text, or unsupported. The file name does not decide this.                                             |
| `src/library/extraction/text.ts`      | Plain-text reader. Checks UTF-8 and reports unreadable bytes.                                                                                                 |
| `src/library/extraction/html.ts`      | HTML reader with `linkedom`. Keeps visible text and drops scripts, styles, and forms. Embedded files are reported, not fetched.                                |
| `src/library/extraction/pdf.ts`       | PDF reader with `pdfjs-dist`. One passage per page that has text, with `{ kind: "page" }`. A page without a text layer is an omission. No OCR.                |
| `src/library/extraction/passages.ts`  | Splits text and HTML reads into passages with `{ kind: "range" }` locations.                                                                                  |
| `src/library/extraction/extractor.ts` | Implements `TextExtractor` from `jobs.ts`. Returns `status`, `text` (the passages joined in order), `reason` (including omissions), and `passages`.           |
| `src/library/knowledge/claims.ts`     | C-10. Course facts for deadlines, exam logistics, and assignment instructions, each tied to a passage. Model path plus a no-model rule path.                   |
| `src/library/knowledge/precedence.ts` | C-10. Pure, read-only view: which claim applies, or which claims stay an open conflict.                                                                       |
| `src/library/knowledge/summaries.ts`  | C-09. Document summary drafts, each linked to the passages it used.                                                                                           |
| `src/library/knowledge/filing.ts`     | C-09. Suggests a course only from the student's existing courses. Low confidence or no model means manual filing.                                             |
| `src/library/store.ts`                | Fact and summary tables and their save and read methods (Decision 3). Lawrence reviews this diff. No other store change.                                      |
| `src/library/jobs.ts`                 | One change (Step 6a, Lawrence's request on 2026-12-07): on a successful read, the job message is the read's reason when it is a non-empty string. Lawrence reviews this diff. |
| `tests/library/extraction/`           | Example tests with small fixture files, and separate property tests.                                                                                          |
| `tests/library/knowledge/`            | Example tests and separate property tests. Tests use a fake model.                                                                                            |

`pdfjs-dist` and `linkedom` are added as dependencies in `package.json`. No other dependency is added. Knowledge modules return drafts. They do not open the database. The job runner passes their drafts to the store methods added in Step 8.

## Stories this plan covers

| Story                                     | What this plan builds                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| US-04 Native searchable extraction        | Text, HTML, and PDF readers, and passages with locations. Xiaolong's word index reads the stored passages.                  |
| US-02, US-03 (extraction side)            | Imported PDFs, local files, and selected embeds are read after the save. Capture itself is Safi's.                          |
| US-07 Equations and diagrams              | The original stays viewable. Pages and regions that cannot be read as text are reported, not described by a model.         |
| US-05, US-06                              | Post-MVP. Scans, images, audio, and video return `unsupported` with a plain reason. No OCR or transcription.                 |
| US-23 Honest processing (extraction part) | `success` (with omissions when needed), `partial`, `failed`, and `unsupported`, with a reason the library screen can show.   |
| US-16 Sourced course facts                | Deadline, exam, and instruction facts drafted by the local model and tied to a passage, with a rule-based path without a model. |
| US-17, US-18                              | The precedence view: a claim-scoped authoritative update, or an unresolved conflict with both sources.                      |
| US-15, US-20 (view part)                  | The pure precedence and conflict view that search and Ask call. Result screens are Iris's. Search is Xiaolong's.            |
| US-11 Summaries (document level)          | Source-linked document summaries. Only the changed document's summary is rebuilt.                                           |
| US-09 Uncertain classification            | Filing suggestions inside known courses, with manual filing always available.                                               |
| US-14, US-11 topic and course summaries   | Stretch. Built only if Steps 1–12 are done by 2026-12-12. Otherwise recorded in Build and Test as not built.                 |

## Rules this plan follows

These come from the approved Inception design (C-06, C-09, C-10), the U-01 business rules, and Lawrence's review answers. Step 0 writes any that are missing into the functional-design folder.

1. Extraction runs in the library after the save returns (rule 15). Two tries, then a visible failure, are already handled by `jobs.ts` (rule 16).
2. The latest successful text read is the searchable one. A partial or failed read is not searchable (rule 18).
3. A PDF whose pages all parsed is a `success`. A page without a text layer is an omission named in the reason. `partial` means the read stopped before the end (Decision 2). A PDF in which no page has a text layer is `unsupported` (added during Step 3).
4. A reader that cannot handle a format says so with `unsupported`. Generated text never replaces the source's pixels or words.
5. A course fact cites a stored passage. A model draft that cites a missing passage, or gives a date not in that passage, is rejected.
6. Similar wording alone does not merge claims or settle authority. Capture time alone does not settle precedence. A student note does not override an instructor instruction.
7. An update affects only the claim it is about. A new assignment deadline does not erase the other syllabus facts.
8. A summary is a derived draft. It cites passages and never replaces them. A failed summary leaves the file and word search usable.
9. A filing suggestion names only a course the student already has. A course name taken from the source does not create a course.
10. Claims, summaries, and suggestions stay inside one course. Unfiled files get no summaries or claims.
11. The authority note on a document is a student label. The precedence view does not treat it as instructor authority.
12. A course move through Lawrence's metadata route marks the moved document's facts and summary for rebuilding in the new course and removes them from the old course's view.

## Model check

Extraction (Steps 1–6), the precedence view (Step 7), and the tables (Step 8) do not call a model. Course facts, summaries, and filing suggestions call the local model (`gemma3:4b`, the team's candidate) only through Xiaolong's `ModelGateway`. Until Gate 2, they are tested with his `fakeGateway`, including its `unavailable` and `invalid_output` modes. `unavailable` means the no-model path. `invalid_output` means the draft is rejected and the error is shown. Without the model, course facts come from the rule-based path, filing is manual, and no summaries are drafted (US-25).

The demo needs the model to do visible work. Course facts with conflicts, and document summaries, are this module's model features, so they come before filing suggestions and the stretch items. Chloe installs Ollama and pulls `gemma3:4b` before Step 9, so Step 12 can test against the real model.

## Generation steps

All code is generated by the coding agent with the AI-DLC rules loaded, one step at a time, and each step is checked off here when done. No file is edited by hand. A problem found later is fixed in the design document first and then regenerated.

- [x] **Step 0. Record and rules.** Append this plan, its review, and the team's approval to `aidlc-docs/audit.md` on this branch (Decision 5). Add rules 3–12 above to `aidlc-docs/construction/u-01/functional-design/business-rules.md` as a new section.
- [x] **Step 1. Extraction types and format detection.** Write `types.ts` and `detect.ts`, with example tests. Add `pdfjs-dist` and `linkedom` to `package.json`.
- [x] **Step 2. Text and HTML readers.** Write `text.ts` and `html.ts`, with fixture tests, including empty, binary, and script-only inputs.
- [x] **Step 3. PDF reader.** Write `pdf.ts`. Fixtures cover a text PDF (`success`, one passage per page), a PDF with one page that has no text layer (`success`, that page named as an omission, the other pages searchable), a PDF that stops parsing partway (`partial`), a PDF with no text layer on any page (`unsupported`), and a damaged file (`failed`). Each page passage ends with a line break, because the store joins passages with no separator.
- [x] **Step 4. Passages.** Write `passages.ts`. Every passage points back into the read by character range or page.
- [x] **Step 5. Extraction property tests.** Write `tests/library/extraction/extraction.property.test.ts` with fast-check. Cover: passages joined in order equal the returned `text`; every range location lies inside the read; the reader never throws on random bytes and returns one of the four statuses; reading the same bytes twice gives the same result. Log the seed.
- [x] **Step 6. Connect the extractor.** Implement `TextExtractor` in `extractor.ts`, and pass it to `createJobRunner` in `src/library/main.ts` in place of `extractionNotConnected`. Add an example test: a saved PDF ends with a succeeded job, and `listPassages` returns its pages. Run the full `npm test`. **Gate 1:** tell Xiaolong and Lawrence on issue 14, with the commit hash.
- [x] **Step 6a. Job message on a successful read.** Added on 2026-12-07 at Lawrence's request on issue 14, after Gate 1: "On a success, set the job `message` to `draft.reason` when that reason is a non-empty string. A success with no omission still has no message. The status stays `succeeded`. Put that in `jobs.ts` on `chloe/extraction`." Change that one line in `runJob` in `src/library/jobs.ts`. Example tests: a saved PDF with a page without text ends `succeeded` with the message "Page 2 has no text layer and was not read."; a fully read PDF ends `succeeded` with no message; a success whose reason is an empty string has no message. This lets the library screen show omissions (US-23, US-07).
- [x] **Step 7. Precedence view.** Write `precedence.ts` with tests. It is pure and needs no model, so it does not wait for Gate 2. Property tests cover: claims from another course never appear; an instructor update replaces only the matching claim; claims without an established basis stay a conflict with both sources; the result does not depend on input order. Design made during Step 7: the `Claim` type is defined in `precedence.ts`, and `claims.ts` (Step 9) produces it. A claim names its course, an exact subject key, a value, the publisher role established by saved evidence, its source passage, and an optional `replaces` value. An instructor claim supersedes only the claims of its subject whose value it explicitly names in `replaces`, so a recaptured old syllabus stays superseded. Without instructor evidence, agreeing claims apply and disagreeing claims stay a conflict. If instructor updates undo each other, every claim stays in an open conflict.
- [x] **Step 8. Fact and summary tables.** Add the tables and their save and read methods to `src/library/store.ts` (Decision 3). A fact row names its course, document, version, and passage. A summary row names its document and the passages it used. A course move or a new version marks them for rebuilding. Example tests cover saving, reading inside the course, and nothing returned for another course. Ask Lawrence to review the `store.ts` diff before the branch merges. Design made during Step 8: three tables, `course_facts`, `document_summaries`, and `knowledge_builds`. A fact cites a passage by its position in the latest successful read of its version; `listCitablePassages(versionId)` returns those passages. The latest successful read is chosen by `created_on`, then by SQLite `rowid` (insertion order), because `created_on` is a day and `id` is a random UUID; this matches the `rowid` tie-break Xiaolong proposed for `latestSuccess()` (corrected on 2026-12-07 after his plan review), and a save that cites a missing passage is refused (rules 25, 28). Saving is refused for an unfiled document or a version that is not current (rule 30). Saving a document's facts replaces its earlier facts. Rows are written for the document's course and version at save time, and the read methods return only rows that still match the document's current course and current version, so a course move or a new version removes them from view without changing Lawrence's move or save code. `listKnowledgeToRebuild(courseId)` names documents with a successful read whose facts or summary were not built for that course and version (rule 32).
- [x] **Step 9. Course facts.** Write `claims.ts`. The rule-based path finds deadline sentences with a date and a subject, like the prototype's. The model path calls the gateway with the course scope and a fact schema, and checks each returned fact against its passage (rule 5). On `unavailable`, only the rule-based facts are kept. On `invalid_output`, the model draft is rejected, the error is shown, and the rule-based facts stay. Tests use `fakeGateway`, including a fake answer with a wrong date, `unavailable`, and `invalid_output`. Design made during Step 9: `draftFacts(input, gateway)` takes the course, the citable passages of one document version (from `listCitablePassages`), the publisher role, and the capture day, and returns `{ facts, rejected, error, model }`; it opens no database, and the caller saves `facts` with `saveFacts`. A passage is sent to the gateway with `passageId` equal to its position in that list, which is the number a fact stores. A fact is one of three kinds, each holding one value per subject: `deadline` (a date), `exam-date` (a date), and `exam-place` (text). The subject key is the item name in lower case with other characters turned into `-`, then the kind, as in Step 7: "Assignment 2" due on a date is `assignment-2:deadline`, and "HW 3" is `homework-3:deadline`. Similar wording never merges two keys. A date fact for an exam name (midterm, final exam, exam, prelim, or quiz with a number) is `exam-date`, and any other date fact is `deadline`, whichever kind the model named, so the rule path and the model path give the same key. Assignment instructions are not drafted in Step 9: an assignment has many instructions, so treating them as one value per subject would show false conflicts in the precedence view; they need their own design before they are added. A date without a year takes the year of the capture day. Rule 5 check for each model fact: its `passageId` names a passage in the list; if its value is a date, that date is one the date finder reads from that passage; otherwise its value appears in that passage (case and spacing ignored); a `replaces` value must also be in that passage. A failed model fact goes to `rejected` with its reason and is not saved. A model fact with the same subject, value, and passage as a rule fact is kept once, as the rule fact. The role is an input: `claims.ts` does not decide who published a source, because the authority note is a student label (rule 11) and no step yet names the saved evidence for an instructor role; the caller passes `unknown` until that is decided. Connecting `draftFacts` to the job runner is not part of Step 9.
- [ ] **Step 10. Document summaries.** Write `summaries.ts`. Changing a document marks only its summary for rebuilding. On `unavailable`, no summary is drafted. On `invalid_output`, no summary is saved and the error is shown. The file and word search stay usable in both cases (rule 8). Tests use `fakeGateway`.
- [ ] **Step 11. Filing suggestions.** Write `filing.ts`. It calls the gateway with the unfiled scope. Example tests check that a suggestion outside the student's courses is rejected, and that `unavailable` and `invalid_output` both leave manual filing.
- [ ] **Step 12. Gate 2, then the real model.** When Xiaolong reports that the gateway can be called, connect Steps 9–11 to his real gateway in place of `fakeGateway`. Run one smoke test with `gemma3:4b` on a sample syllabus and an announcement that moves a deadline. Record what it returned, including wrong answers.
- [ ] **Step 13. Stretch, only if time allows.** Typed relations between claims (US-14), and topic and course summaries (US-11).
- [ ] **Step 14. Code summary.** Add an extraction and knowledge section to `aidlc-docs/construction/u-01/code/code-summary.md`. Leave Lawrence's section in place.

## Hand-offs

| Gate   | Direction         | Signal                                                                                                     |
| ------ | ----------------- | ---------------------------------------------------------------------------------------------------------- |
| Gate 1 | Chloe to Xiaolong | After Step 6: a saved file has a successful text read with stored passages.                                |
| —      | Xiaolong to Chloe | After his Step 1: the `ModelGateway` interface and `fakeGateway` are on `construction/01-functional-design`. Step 9 starts then. |
| Gate 2 | Xiaolong to Chloe | The model gateway can be called. Step 12 starts then.                                                      |
| —      | Chloe to Lawrence | After Step 6: his Ask route can start. After Step 8: he reviews the `store.ts` diff. After Steps 7 and 9: Ask can show course facts and conflicts. |
| —      | Chloe to Iris     | After Steps 6–10: the screens can show extraction status, omissions, course facts, conflicts, and summaries. |

This branch merges into `construction/01-functional-design` one branch at a time, as agreed on issue 14. Build and Test is shared. Operations is not part of this plan.

## Open questions

None. Question 4 was answered by Xiaolong on issue 14 on 2026-12-06 (Decision 4).

## Checklist for this review

- Files stay under `src/library/extraction/`, `src/library/knowledge/`, and `tests/library/`, apart from one line in `main.ts` (Step 6), two dependencies in `package.json` (Step 1), the job message on a successful read in `jobs.ts` (Step 6a), and the fact and summary tables in `store.ts` (Step 8).
- Passages use Lawrence's `PassageDraft` shape and are stored by his store.
- Extraction, the precedence view, and the tables do not call a model.
- No knowledge module opens the database.
- Course scope holds for facts, summaries, suggestions, and the precedence view.
- Post-MVP formats are reported as `unsupported`, not faked.
- The model features this module adds can be shown in the demo, and the product still works without the model.
