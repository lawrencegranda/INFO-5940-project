# U-01 Passages Store Plan

**Stage:** Construction / Code Generation, follow-on plan
**Unit:** U-01 Local Course Copilot
**Branch:** `lawrence/metadata-ask`
**Status:** Approved on 2026-12-06 by the instruction to build it. The original file stays. The extracted words are the passages.
**Decisions:** `u-01-extraction-review-questions.md`, Question 1 answer B and Question 2 answer A.

## Why passages are the stored read

The original file stays. A save already writes the PDF or HTML bytes in `data/originals/`, and a metadata edit does not rewrite them. Passages are not that file. They are the words extracted from it, each with a page or a character range, so a quote can point back at the original.

A citation has to point at a page or a character range. One extracted text blob has no pages. Saving that blob and also a passage list means two copies of the same words that can drift. The passage list is the extracted read. Joining the passages in order is the text search uses until Xiaolong builds the word index. The original bytes remain beside that.

The list is written once, when the reader finishes. A PDF page number exists only while that file is being read. Rebuilding passages later from a blob cannot get the page back.

## When a read has passages

| Result                     | Passages                                                                                               | Search                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `success`                  | One or more. A text or HTML read uses character ranges. A PDF uses one passage per page that has text. | Yes. The text is the passages joined in order. |
| `success` with empty pages | Pages with no text are omissions in the reason. They are not passages.                                 | Yes. The pages that have text stay searchable. |
| `partial`                  | Whatever passages finished before the read stopped.                                                    | No.                                            |
| `failed` or `unsupported`  | None.                                                                                                  | No.                                            |

A success can have zero passages only when the file parsed and contained no text at all. Search then has nothing to return, and the reason says so.

## Steps

- [ ] **Step 1. Table.** Add `passages` with the text read id, the quote, the position in the read, and a location. A location is a character range or a PDF page. `text_reads.body` already exists. Stop using it as the source of the words. Search reads the passages joined in order. Do not keep writing a second copy of those words into `body`.
- [ ] **Step 2. Save.** When a successful read is recorded, save its passages in that order. The searchable text is those passages joined. A partial read's passages are stored and excluded from search.
- [ ] **Step 3. Tests.** A PDF-shaped success with one empty page keeps the text page searchable and records the empty page as an omission. A failed read has no passages. Joining the passages reproduces the read text.

Chloe's reader fills the list. This plan only stores it. Her Step 6 waits on these three steps. Ask still waits on her text read and Xiaolong's gateway.

## After the steps

Push `lawrence/metadata-ask`. Then merge that branch into `construction/01-functional-design`, so Chloe's branch can see both the passages table and `unsupported`. Do not merge her branch into this one.
