# U-01 Functional Design Plan — M-03 and M-04 Contracts

**Stage:** Construction / Functional Design / Part 1 — Plan
**Unit:** U-01 Local Course Copilot
**Status:** Team answers are recorded. The functional design for this slice is in `aidlc-docs/construction/u-01/functional-design/`. Section 3 below is the earlier proposal. Where it disagrees with the team answers, the artifacts govern. No application code.
**Branch:** `construction/01-functional-design` (local only)
**Driver:** Lawrence Granda
**Timestamp:** 2026-12-03T22:40:53Z

**Ownership recorded:** On Thursday, December 3, 2026, during the INFO 5940 class period, the team agreed verbally. Lawrence owns M-03 API and Workflow and M-04 Evidence Store. The written record is [construction-resumption-questions.md](construction-resumption-questions.md), answer B on Question 1. Safi, Iris, Chloe, and Xiaolong remain the Inception proposals until their own acceptance is recorded.

**Inputs:** [unit of work](../../inception/application-design/unit-of-work.md), [dependencies](../../inception/application-design/unit-of-work-dependency.md), [story map](../../inception/application-design/unit-of-work-story-map.md), [component methods](../../inception/application-design/component-methods.md), [execution plan](../../inception/plans/execution-plan.md).

This plan designs the business contracts other modules call. It does not choose a database, hash algorithm, file layout, or transport. Those belong to later NFR and infrastructure design.

## 1. What this review covers

Teammates need a stable contract for five handoffs:

| Contract                     | Caller                           | Provider                                             | Already fixed in Inception                                                                                                                                           |
| ---------------------------- | -------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capture input                | M-01, M-02                       | M-03, then M-04                                      | `IngestionRequest` and `CapturedItem`. No credentials in the payload.                                                                                                |
| Original and version storage | M-03                             | M-04                                                 | Same source and same original-byte digest reuses the version. A changed digest creates a new preserved version. `capturedAt` on an existing version stays unchanged. |
| Extraction handoff           | M-03 calls M-05; M-05 reads M-04 | M-04 `ProcessingEvidencePort` and `commitExtraction` | Original is stored before extraction. M-05 returns `ExtractionDraft` and does not write. Passage IDs are assigned at commit.                                         |
| Retry                        | M-02 through M-03                | M-03, using M-04                                     | A derived retry keeps the stored original version. Cancel keeps preserved evidence.                                                                                  |
| Course-scoped reads          | M-02, M-08, M-09, and M-03/C-13  | M-04 `EvidenceReadPort`                              | Every read except course listing checks current membership. A foreign reference returns `not_found_in_scope`.                                                        |

The questions below are the decisions Inception left open: who forms the source key, what a byteless capture means, which step names exist, whether retry is manual, and how pending items are read.

## 2. Proposed flow

```mermaid
flowchart TD
    Capture["M-01 or M-02 capture input"]
    Api["M-03 accept"]
    Store["M-04 preserve original"]
    Extract["M-05 read original and return draft"]
    Commit["M-03 commit extraction in M-04"]
    Member["Accepted membership"]
    Read["Course-scoped reads"]
    Retry["Manual retry"]
    Capture --> Api --> Store --> Extract --> Commit --> Member --> Read
    Retry --> Store
    Retry --> Extract
```

**Text alternative:** M-01 or M-02 submits a capture to M-03. M-03 asks M-04 to preserve the original. M-05 then reads that stored original and returns a draft. M-03 commits the draft through M-04. Course-scoped reads see the document after accepted membership. A manual retry returns either to preservation, when nothing was stored, or to extraction, when the original remains.

## 3. Contract statements this plan will write after approval

These statements are the proposed functional design. They are not artifacts yet.

1. **Capture input.** M-01 and M-02 submit `IngestionRequest`. Each selected item has its own `itemKey`, origin, media type, outcome, and limitations. A child that could not be read remains an item. M-03 rejects a payload that chooses an arbitrary path, URL, or executable action.
2. **Original and version storage.** M-04 computes the digest from stored original bytes. The digest algorithm is named later. Source identity for a web item is the safe `sourceUrl` M-01 sends. Source identity for a local item is the `importIdentity` M-02 sends. Same source and same digest yields `disposition: "unchanged"`. A different digest yields `new_version`. `not_stored` creates no version. Metadata and extraction do not create a version.
3. **Extraction handoff.** M-03 calls M-05 only after `preserveOriginal` succeeds. M-05 calls `readSelectedOriginal(itemRef)` and receives bytes plus `StoredVersionIdentity`. It does not receive a course-scoped `VersionRef` and it does not write. M-03 commits one immutable revision. Passage IDs are created there. A partial draft may be committed with its omissions. A course-scoped `PassageRef` exists only after `attachMembership`.
4. **Retry.** The proposed MVP step names are `preserve_original`, `extract_native`, and `publish_lexical`. The user starts a retry from M-02. M-03 checks that the step belongs to the authorized run. `extract_native` retry after a successful commit adds a new extraction revision and new passage IDs. The previous passage text stays readable. `publish_lexical` retry does not create a version or an extraction revision.
5. **Course-scoped reads.** `listCourses` is the only unscoped read. Document, history, passage, original, and search reads require `courseId` and current membership. M-08 and M-09 use read and query ports only. Pending items are visible on that run's `RunReport`. They are absent from `listDocuments`.

**Testable properties to record in the later artifacts:** round-trip of stored original bytes to a scoped original read; invariant that an unchanged digest does not add a version or change `capturedAt`; invariant that a new extraction revision does not rewrite an older passage ID. Partial property-based testing applies to those properties when tests are generated. This plan does not select a test framework.

## 4. Plan checklist

- [x] Load U-01, the story map, component methods, and dependencies.
- [x] Record the December 3 ownership answer and start Functional Design planning.
- [x] Limit this review to capture input, original and version storage, extraction handoff, retry, and course-scoped reads.
- [x] Separate fixed Inception rules from the open questions below.
- [x] Collect a deliberate team answer for every question in this file.
- [x] Review those answers for ambiguity and ask a follow-up if any answer is unclear.
- [x] Generate `business-logic-model.md`, `business-rules.md`, and `domain-entities.md` for this M-03/M-04 slice.
- [x] Add the testable-properties section to those artifacts.
- [x] Present the functional design for team approval before any later Construction stage.

Application code, commits, and pushes stay out of this review.

## 5. Words used in the questions

A **saved original** is the file or page bytes the student actually captured. A **version** is one saved original. Saving the same material again with different bytes adds another version. It does not overwrite the earlier one.

A **passage** is one quotable piece of text taken from a saved original, with its location. A location might be a character range, a PDF page, or a time range in a recording. Passages are how an answer points at the exact place in the saved material.

The IDs are names for those things so a later screen can find them again:

| Name                    | What it names                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source                  | The page or file the student pointed at, such as one Canvas assignment URL or one imported paper.                                                                           |
| Version                 | One saved copy of that source's bytes.                                                                                                                                      |
| Extraction              | One attempt to pull text out of that version. A second attempt does not erase the first.                                                                                    |
| Passage                 | One quote inside one extraction.                                                                                                                                            |
| Course-scoped reference | Source + version + extraction + passage, plus the course the student filed it under. Search and the assistant use this. A bare ID is not permission to read another course. |

**No bytes** means the app has nothing to store for that item. The usual cases are: the embedded page or file never arrived; the student did not select that embed; a local file was empty or could not be read; the capture was cancelled before any data arrived. The outer Canvas page can still have bytes when the embedded page has none.

The first draft of these questions used module codes. This section replaces that draft. No team answer was recorded on the first draft.

## 6. Questions for the team

Each question includes the situation it is deciding. Answer in this file. Write the choice on the line after `[Answer]:`.

## Question 1

A Canvas page can be a wrapper around the material that matters, such as an embedded page or PDF. The wrapper may save successfully while the embedded material does not arrive. The student needs to see both facts, including why the embedded material is missing. A missing embed is not the same as "the whole capture failed," and it is not the same as "we never tried."

There are no bytes for an item when the embedded page or file never arrived, the student did not select it, a local file was empty or unreadable, or the capture was cancelled before any data arrived. The wrapper can still have its own saved bytes.

How should that result be recorded?

A) Keep a separate result for the wrapper and for each embedded item. The browser records the reason the embed has no bytes, such as blocked embed, login wall, empty file, cancelled capture, or not selected. Do not ask a model to decide whether the capture failed. A model must not invent the missing file.

B) Keep the same separate results and browser reason. A local model may add a plain-language note such as "this page looks like a wrapper and the useful material is the embedded file we could not read." That note cannot change the saved or failed result, and the browser reason still appears when the model is unavailable.

C) Ask a model to decide whether the capture failed because of an embed, and to write the reason the student sees.

D) Other (please describe after [Answer]: tag below)

[Answer]: A

## Question 2

A student saves the same Canvas assignment twice. The address can look different the second time because the site adds a login token or a `#comment`, even though it is the same assignment. We need a rule for "this is the same page" so the second save becomes history of that page instead of a second unrelated document. Login tokens must not be stored in the library.

Who turns the address into that stable page identity?

A) The browser extension cleans the address before the save is sent. It removes the login token, the `#comment`, and other session parameters. The library compares the cleaned address exactly and does not clean it a second time.

B) The browser extension sends the address as shown. The library cleans it before deciding whether the page is the same one.

C) Other (please describe after [Answer]: tag below)

[Answer]: A

## Question 3

A student imports a file from their computer, then later imports it again. The file name might change. The bytes might also change, for example when a syllabus PDF is revised. Identical bytes should be the same saved version. Changed bytes can still be a new version of the same document, rather than a brand-new document, when the library recognizes the same imported file.

The remembered file identity should be created the first time that file is imported. A stable file path can be that memory when the computer provides one. The display name alone is weak, because many courses have a file named `syllabus.pdf`.

How should a later import be matched?

A) Use two steps. If the bytes are identical, keep the same saved version even when the file name changed. If the bytes changed and the library still recognizes the same imported file, save a new version of that same document. If the bytes changed and the file is not recognized, save a new document. The student can later say two documents are the same.

B) Use the file name only. The same file name is the same document. Identical bytes are not required.

C) Use the bytes only. Identical bytes are the same version. Any change in the bytes creates a brand-new document, even when the student imported the same file again.

D) Other (please describe after [Answer]: tag below)

[Answer]: The team described three cases instead of choosing A, B, or C. See the follow-up questions. Case 1: a byte-identical save stays the same saved file, and the date showing that it is current moves to today. Case 2: the same address with revised bytes becomes a new version with that save's date. Case 3: the same syllabus can arrive later from a different source, possibly with different bytes. The newer copy should become the current one. Whether that match is automatic or asks the student is not decided yet.

## Question 4

Saving course material happens in steps. The original file can be stored, text can be pulled out of that file, and that text can be made searchable by words. Later, the app can also write a summary or a meaning-based search index. Those later steps can fail without losing the saved file.

Which failures should the student be able to retry from the library in this first design?

A) Retry only three jobs: save the original again, pull the text out again, and rebuild word search. Leave summary and meaning-based search retries for a later design.

B) Retry those three jobs, and also retry a failed summary and a failed meaning-based index, in this same design.

C) Other (please describe after [Answer]: tag below)

[Answer]: The team split failures by where they are shown. Getting the file into the library can fail in the Chrome extension, and those failures are shown there. After the file is stored, the library can retry its jobs because the file is already safe. Indexing and summary problems are shown in the library. The word "extraction" still needs a follow-up, because it can mean getting the file or pulling text out of the file.

## Question 5

A save or a text extraction can fail because a page was blocked or a file was empty. The failure is visible to the student.

Who starts the next attempt?

A) Only the student, by choosing Retry. The app does not retry on its own.

B) The app retries once by itself, then waits for the student to choose Retry if that attempt also fails.

C) Other (please describe after [Answer]: tag below)

[Answer]: B. Try twice, and if both fail, then tell the user.

## Question 6

This is only about a save that stored nothing, then a later save that stored the file. It is not about two different versions of a syllabus.

Example: on Monday the embedded PDF never arrives, so the library has no file. The student can see "embedded PDF blocked." On Tuesday the student saves again and the PDF arrives. The library now has the file.

The failure record matters only if someone still needs to see that Monday failed, and why. After Tuesday succeeds, the saved PDF is the same either way. No quote or course fact depends on the failed Monday attempt, because nothing was stored.

What should Tuesday's success do to Monday's failure?

A) Keep Monday visible as a failed attempt, with the reason. Tuesday is a separate successful save.

B) Remove Monday's failure from view once Tuesday succeeds. The student sees one successful save.

C) Other (please describe after [Answer]: tag below)

[Answer]: B. No need to keep failed attempts. A log is enough.

## Question 7

This is one saved file whose text is read twice. The file bytes stay the same. This is not a revised file and not a second source.

Example: the syllabus PDF is already in the library. The first text read succeeds for pages 1 and 2, then fails on page 3. A search result quotes "Exam is December 15" from page 2. The student retries. The second read gets all three pages. Page 2's words may come back the same, or the reader may split them differently.

The choice is what happens to the first quote.

A) Keep the first read. The second read is stored beside it. The old quote still opens "Exam is December 15" on page 2. The newer read is the one used for new searches.

B) Replace the first read with the second. The old quote is no longer a saved passage. New searches use only the second read.

C) Other (please describe after [Answer]: tag below)

[Answer]: B. Overwrite with the latest successful read. A failed or partial earlier read is a no-confidence state and must not stay searchable. If the later read succeeds and disagrees with the earlier one, keep the latest success only.

## Question 8

A file can be saved before the student places it in a course. Search, saved-evidence answers, and the coding assistant must not treat that unfiled file as course material.

Where can the student see the unfiled file?

A) Only on the status screen for that save. It does not appear in a course reading list, in search, or to the assistant until the student files it in a course.

B) On that save's status screen, and also in one library inbox of everything not yet filed in a course.

C) Other (please describe after [Answer]: tag below)

[Answer]: B. The unfiled file appears on that save's status screen and in a library inbox of everything not yet filed.

## Question 9

The questions above are the review of how saving, versions, extraction, retry, and course reading should behave. Functional design documents, application code, commits, and pushes stay stopped until the team answers them.

Is this the set of questions the team will answer?

A) Yes. Answer Questions 1 through 8 in this file.

B) No. Change the questions before the team answers them. Describe the change after the answer tag.

C) Other (please describe after [Answer]: tag below)

[Answer]: A. Recorded after implementation on 2026-12-14: Questions 1–8 and the four follow-up clarifications were answered and Functional Design proceeded on that set, so the set was the right one. This confirms the question set retroactively and changes no earlier answer.
