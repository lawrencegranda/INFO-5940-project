# U-01 Metadata, Recovery, Fallback, and Ask Plan

**Stage:** Construction / Code Generation, follow-on plan
**Unit:** U-01 Local Course Copilot
**Branch:** `lawrence/metadata-ask`, cut from `construction/01-functional-design` at `2b89666`
**Status:** Approved on 2026-12-05. Steps 1–6 are implemented. Steps 7–8 stay planned.

This plan covers Lawrence's remaining stories. It does not redo the twelve library steps, Inception, the save rules, or the laptop map. Safi, Iris, Chloe, and Xiaolong still branch from `construction/01-functional-design`.

## What the code has to get right

The current library stores bytes, versions, a course id, and job status. It has no title, folder, tags, authority note, or metadata revision. A metadata edit has to change those labels without creating a version or rewriting `data/originals/`.

A course move is a filing change. The same document id and version ids remain. After the move, the old course's read, history, original, and stored-text scan return the same not-found body as a missing file. The new course returns the document. The bytes and the first-saved date stay.

Two edits can race. The client sends `expectedRevision`, the number it last read. The store updates only when that number matches. A mismatch returns 409 and the current revision, and the stored fields stay as they were. The application design already requires this. The update is one database transaction, so a crash cannot save the title and leave the old course.

The authority note is text the student typed. It does not make the file an instructor update. Page text and the note cannot start a save, move a course, or merge two files.

Folder is a label string on the document. This pass does not build a folder tree.

Tags are a list of strings. The store trims each tag, drops empty tags, and keeps one copy of a repeated tag. Order follows the request.

A new document starts at revision 1. Title starts empty. Folder, tags, and authority note start empty. A successful edit increases the revision by 1.

The metadata route does not start extraction, a summary, or a word index. Those writers belong to Chloe and Xiaolong. This route does not pretend they ran.

## Stories

| Story                     | What this plan builds                                                                         | What it does not build                          |
| ------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| US-10 Correct metadata    | The fields, the revision check, and the course move.                                          | Iris's edit screen.                             |
| US-23 Recover processing  | Job status that can say `unsupported`, still visible after failure. Retry keeps the original. | Chloe's adapter and Iris's recovery screen.     |
| US-25 Use without a model | A test that save and course read work while extraction fails and no semantic score exists.    | Xiaolong's word index and Ollama timing record. |
| US-26 Ask                 | The route contract below. The code waits for search text and the model gateway.               | Iris's Ask screen and the model call.           |

## Metadata route

`POST /documents/:documentId/metadata`

```json
{
  "expectedRevision": 1,
  "title": "Week 1 syllabus",
  "folder": "Lectures",
  "tags": ["deadline"],
  "authorityNote": "Student label only",
  "course": { "id": "info-5940", "title": "INFO 5940" }
}
```

Success is 200:

```json
{
  "documentId": "...",
  "revision": 2,
  "courseId": "info-5940",
  "title": "Week 1 syllabus",
  "folder": "Lectures",
  "tags": ["deadline"],
  "authorityNote": "Student label only"
}
```

A stale edit is 409:

```json
{ "error": "revision-conflict", "revision": 2 }
```

A missing document is 404 `{ "found": false }`. The body does not say which course holds it.

A destination course that does not exist yet is created, the same way a save already creates a course. An edit does not delete a course that no longer has documents.

The original-byte route and the version list are unchanged by a successful edit.

Every request includes `title`, `folder`, `tags`, `authorityNote`, and `course`, even when a label did not change. A missing field is 400 and changes nothing. An empty string clears title, folder, or the authority note. An empty list clears tags.

`course: null` moves a filed document back to the inbox. That is accepted only when `folder` is `""`. A folder cannot exist on an inbox document. If `course` is null and `folder` is not empty, the response is 400 and nothing changes. Title, tags, and the authority note may remain on an inbox document.

A request that names a course keeps or moves the document there. Folder may be set in that case. The same document id and version ids remain. The old course then gets the same not-found body as a missing file.

## Recovery

The extraction handoff may return `success`, `partial`, `failed`, or `unsupported`. The library still tries twice. The job status after those tries is:

| Handoff results                                                                                     | Job status    | Original file                                           |
| --------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------- |
| One `success`, including a PDF whose pages all parsed and whose empty pages are listed as omissions | `succeeded`   | Kept. Search can use the passages joined in order.      |
| `partial` and no later `success`                                                                    | `failed`      | Kept. The partial text is stored and is not searchable. |
| Two `failed`                                                                                        | `failed`      | Kept. The reason is the latest handoff reason.          |
| Two `unsupported`, or `unsupported` with no `success`                                               | `unsupported` | Kept. The reason is the latest handoff reason.          |

`GET /jobs/:jobId` returns that status. `POST /jobs/:jobId/retry` resets the attempts and runs again. A retry does not delete versions or originals.

A parent page and an embed stay separate saves, as the twelve steps already do. This plan does not add a new recovery upload route.

## No-model behavior

No new route. The test saves a file with the failing extractor and the missing semantic score, then lists the course and reads the document. Both succeed. The job is `failed` or `unsupported`, and the original is readable. The test does not call Ollama and does not require the word index.

## Ask, not executed with the steps below

`POST /courses/:courseId/ask`

```json
{ "questionId": "q-1", "text": "When is the draft due?" }
```

The route reads only that course. A course the library does not have is 404 `{ "found": false }`, the same as the other course reads. Ask calls `searchCourse` with the question text, then `fetchPassages` on the hit refs. `searchCourse` returns previews of at most 320 code points. The model is sent only the quotes `fetchPassages` returned. A shortened quote stays `complete: false`, and only that returned text may be cited.

An `ok` search with no hits is the disclosed empty result, and the model is not called. `index_unavailable` is a disclosed search failure, and the model is not called. A question with no words is the same empty result, because `searchCourse` returns `ok` with no hits.

The model gateway is `generate` on Xiaolong's `ModelGateway`, with course scope and the fetched quotes. The requested JSON is `{ "text": string, "passageIds": string[] }`. After the gateway returns, Ask fetches those refs again for the same course. A passage that moved or was unfiled is no longer retrieved. Every `passageId` must be one of the passages still in the course, and there must be at least one. A missing citation, or a citation outside that set, is an error, and the answer is not shown. `invalid_output` is the same error. When the gateway is `unavailable`, the response is retrieval-only only for passages still in the course, and it says no generated answer is available. If none remain, the result is `no-evidence`. A finished question is kept if later requests are rejected before they become questions, and it is not kept if a newer valid question supersedes it. A passage the model saw but did not cite can still affect the answer text if that passage leaves the course during generation. That case is accepted for these steps.

The response is one of:

| Status               | When                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `answer`             | The model returned text, and every citation is in the fetched set. Includes `questionId`, citations, and the model name. |
| `retrieval-only`     | Passages were fetched and the gateway is `unavailable`.                                                                  |
| `no-evidence`        | The search is `ok` and has no hits.                                                                                      |
| `search-unavailable` | The search status is `index_unavailable`.                                                                                |
| `error`              | The output is invalid, or a citation was not in the fetched set.                                                         |

Ask state is in the library process, keyed by course id. It is not written to SQLite. A restart clears it. A new question in the same course replaces the visible result. An older in-flight request cannot overwrite that newer result. Course A and course B do not share a result.

Ask cannot save, edit metadata, retry a job, or read another course. The question text is data. It cannot trigger those actions.

Chloe's text read, `searchCourse`, `fetchPassages`, and the model gateway are on this branch. Step 7 and Step 8 use the stand-in gateway. A local model is not required to finish them.

## Where the code goes

| Path                                     | Change                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| `src/library/domain.ts`                  | Metadata fields, revision, and `unsupported` on the text-read status.           |
| `src/library/store.ts`                   | Columns and the transactional update. Bytes and version rows are not rewritten. |
| `src/library/jobs.ts`                    | Map the four handoff results onto the job status table above.                   |
| `src/library/server.ts`                  | The metadata route. Ask is added only with Step 7.                              |
| `tests/library/ask.example.test.ts`      | The Step 8 cases. The stand-in gateway. No Ollama call.                         |
| `tests/library/metadata.example.test.ts` | Correction, conflict, course move, unchanged bytes.                             |
| `tests/library/recovery.example.test.ts` | Unsupported status and a retry that keeps the original.                         |
| `tests/library/no-model.example.test.ts` | Save and read with a failing extractor and no semantic score.                   |

## Steps to execute after approval

- [x] **Step 1. Metadata fields.** Add the columns and revision 1 on new documents.
- [x] **Step 2. Correction route.** Require all five fields. Implement the success, 400, and 409 bodies above. `course: null` unfiles only when `folder` is empty.
- [x] **Step 3. Course move.** Same route. Old course hides the document. New course returns it. Bytes and version ids stay.
- [x] **Step 4. Metadata tests.** Successful edit, stale revision, course move, unchanged original bytes.
- [x] **Step 5. Recovery status.** Implement the job status table. Existing retry stays.
- [x] **Step 6. No-model test.** Save and course read succeed while extraction fails and no semantic score exists.

## Steps that stay planned

- [x] **Step 7. Ask route.** Implement the contract above. Search with `searchCourse`, then fetch with `fetchPassages`, then call the gateway with the returned quotes. Do not start this step with the six steps above.
- [x] **Step 8. Ask tests.** No evidence, a search-unavailable index, a bad citation, a missing model, and a late course A answer that must not appear for course B. Use the stand-in gateway.

## Later test that stays open

`tests/library/thresholds.later.test.ts` stays todo until X and Y are measured. This plan does not choose those numbers.

## Deadlines by date

Issue 29. Lawrence owns this read. It uses the facts Chloe already stores and does not change `draftFacts`. The rules are 33 and 34 in `business-rules.md`. The MCP tool that calls the route is Safi's, in the capture plan, and is not a step here.

`GET /deadlines`

Optional repeated `course`. With none, the read covers every course. An unknown course id is 404 `{ "found": false }`.

| `start` | `end` | `include_past` | Window |
| --- | --- | --- | --- |
| absent | absent | false, the default | Today through the future. |
| absent | set | false | Today through that day, inclusive. |
| absent | absent | true | Every deadline and exam date. |
| absent | set | true | Every such date through that day. |
| set | absent | ignored | That day onward, even when the day is past. |
| set | set | ignored | That inclusive window, even when the start is past. |

`include_past` applies only when `start` is absent. A bound that is not `YYYY-MM-DD` is 400. The body is `{ "found": true, "value": { "range", "items", "unparsed", "notBuilt" } }`. `range` records `start`, `end`, and `includePast`. Each item has its course, the subject, the stored date text, the parsed day, the quote, `applies` or `conflict`, and the document, version, and passage number. `exam-place` is absent. `notBuilt` lists the document, version, and course, as the conflicts read does. Today is the server's local calendar day.

- [ ] **Step 9. Deadline route.** Implement the read above. Do not change how facts are drafted, and do not add the MCP tool.
- [ ] **Step 10. Deadline tests.** The default includes today and excludes yesterday. An end alone stops at that day. `include_past` with no bounds includes a past day. `include_past` with an end and no start includes a past day on or before that end. A past start is included even when `include_past` is false. Both bounds clip. An unparsed value is returned on a narrow window. An exam place is absent. No course parameter returns facts from two courses. A course parameter returns only that course. An unknown course is 404.
