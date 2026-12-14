# Chloe's Extraction Plan — Review Answers

**Stage:** Construction / Code Generation review
**Plan reviewed:** `aidlc-docs/construction/plans/u-01-extraction-code-generation-plan.md` on `chloe/extraction`
**Answered by:** Lawrence, 2026-12-06; Question 4 by Xiaolong, recorded 2026-12-14 after implementation.
**Status:** All six questions are answered. Question 4 was recorded retroactively, after the gateway it describes had shipped.

Chloe's reader can return text, a status, and a reason. The library today saves one text body for that read. It does not save a quotable piece with its page or character range. Her questions ask who adds that, how a PDF with an empty page is classified, where facts and summaries are stored, who appends `audit.md`, and what to do before `unsupported` is on the shared branch.

## Question 1

Why store passages at all? Can the read just be stored as passages, instead of a body plus a separate list? When is the passage list created, and does every read have one?

The original file stays in `data/originals/`. Passages are the words extracted from that file, not a replacement for it. A successful read stores those passages, each with a page or a character range. The searchable text is the passages joined in order. There is not a second copy of the extracted words that can disagree with the passages.

The list is created once, when the reader finishes a successful read. It is not rebuilt later. A later rebuild cannot recover a PDF page number.

A failed read and an unsupported read have no passages. A partial read may keep the passages finished before it stopped, and those passages are not searchable. A PDF page with no text layer is an omission in the reason, not a passage.

Lawrence adds the `passages` table before Chloe's Step 6. Her reader fills the list. His store saves it.

A) Store a body and also a passage list copied from that body.

B) Keep the original file. Store the extracted words as passages only, not as a second text blob. The searchable text is the passages joined in order. Lawrence adds the table before Chloe's Step 6.

C) Do not store passages. Rebuild them from the body later.

[Answer]: B

## Question 2

A PDF can parse every page while one page has no text, such as a scanned figure. The current job table treats a `partial` read as failed, and a failed read is not searchable. If that PDF is called `partial`, the whole syllabus drops out of search.

Chloe's proposal: if every page parsed, the read is `success` and stays searchable. Pages with no text are listed as omissions in the reason. `partial` means the read stopped before the end, and that read stays unsearchable.

A) Accept that proposal. A success with an omission reason is still a succeeded, searchable job.

B) Any page without text makes the whole read `partial` and unsearchable.

C) Keep the words searchable and also mark the job `partial`.

[Answer]: A

## Question 3

Course facts and summaries need tables. Chloe's knowledge code does not write the database. Lawrence's metadata plan does not add those tables.

A) Chloe adds the tables on her branch. Lawrence reviews the `store.ts` diff before it merges.

B) Lawrence writes another plan and adds the tables. Chloe waits.

C) Facts and summaries stay in memory and are not saved.

[Answer]: A

## Question 4

This question is for Xiaolong. It was recorded on 2026-12-14, after implementation, and matches the gateway that shipped.

Her fact, summary, and filing steps assume one gateway call. It takes a prompt plus the passages and returns structured JSON, or a result that says the model is unavailable.

A) Yes. That is the gateway shape.

B) No. He names the shape, and she adjusts Steps 8–11 before writing them.

C) He does not have a plan yet. He adopts this shape.

[Answer]: A. Recorded after implementation on 2026-12-14: `src/library/gateways/contracts.ts` defines exactly this shape, one `generate` call taking `scope`, `prompt`, `passages`, and a JSON Schema, returning `ok` with structured data, `unavailable`, or `invalid_output`. The shipped Ollama adapter (`src/library/gateways/ollama.ts`) and the fake follow it, so Steps 8–11 were correct as written. The comment in `contracts.ts` names this as Chloe's question 4.

## Question 5

Who appends `audit.md` for Chloe's plan?

A) Lawrence. Chloe does not edit `audit.md`.

B) Chloe appends it on `chloe/extraction`. The branches are not being merged at the same time. When they merge, both entries are kept and ordered by timestamp.

[Answer]: B

## Question 6

`unsupported` exists on `lawrence/metadata-ask` and not yet on `construction/01-functional-design`. Chloe's branch started from the shared branch.

A) Lawrence merges `lawrence/metadata-ask` into `construction/01-functional-design` before she connects the extractor. Until that merge, she may send `unsupported` as `failed` with a plain reason.

B) She branches from `lawrence/metadata-ask`.

C) She never uses `unsupported`.

[Answer]: A
