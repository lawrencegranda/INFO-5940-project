# U-01 Business Rules — Save, Version, and Read

**Stage:** Construction / Functional Design
**Unit:** U-01 Local Course Copilot
**Status:** Approved on 2026-12-04 for saving, versions, extraction handoff, retry, and course reading. Numeric similarity thresholds are measured later. A later module adds a missing business rule to this folder. It does not start a second functional design.

## Saving

1. The browser extension cleans a web address before sending the save. The library compares that cleaned address and does not clean it again.
2. A wrapper page and each embedded item have separate results. If an embed has no bytes, the browser records the reason: blocked embed, login wall, empty file, cancelled capture, or not selected. When the site answers for a same-site file, the reason follows that answer: a 404 shows "File not found.", a 401 or a confirmed sign-in page asks the student to sign in (login wall), a 403 shows "Access denied.", and any other HTTP error shows "Couldn't download the file" with the status code. A fetch that fails with no usable response shows "Couldn't download the file." Blocked embed is kept for embeds the capture policy skips, such as a file on another site. (Lawrence, issue #14, 2026-12-11.) The wrapper can still be saved, whatever the file's result. A model does not decide that the embed failed, and it does not invent the missing file.
3. No bytes means there is nothing to store for that item. The usual causes are an embed that never arrived, an embed the student did not select, an empty or unreadable local file, or a cancel before any data arrived.
4. A failed attempt that stored nothing does not remain in the visible history after a later success. A log is enough.
5. The extension tries a transfer twice. Its job ends when the file is stored, or when both tries have failed. Text extraction does not run inside the extension.

## Versions

6. Identical bytes are the same version, whatever the file name or source place. The first-saved date stays. Last confirmed becomes today.
7. The same cleaned address with different bytes adds a new version. The older version stays openable. The new version's first-saved date is the day it arrived, and that version is current.
8. A remembered local file with different bytes adds a new version of that file. The display name does not decide this.
9. A file from a different place, with different bytes, is compared only inside the same course, and only after background text extraction. X is the literal-overlap threshold. Y is the semantic-similarity threshold. Both numbers are measured later.
10. Literal overlap below X keeps the files separate. The library does not ask the student.
11. Literal overlap of at least X and semantic similarity of at least Y adds the new file as the current version. The older file stays in the history. The student is told and can split a wrong match.
12. Semantic similarity below Y, when that score is confident, keeps the files separate. The library does not ask the student.
13. If the semantic score is missing or not confident, and literal overlap is at least X, the library flags the pair for the student. The student decides whether the files are the same. The library does not merge them on keywords alone.
14. Files in different courses are not merged or flagged by this rule.

## Text extraction and later jobs

15. Text extraction, word search, summary, and meaning search run in the library after the file is stored. The student can continue using the browser while they run.
16. Each automatic attempt runs twice. If both attempts fail, the student is told. Capture and transfer failures are shown in the extension. Text extraction, word search, summary, and meaning-search failures are shown in the library.
17. The student can retry a stored file's library jobs as many times as they choose.
18. The latest successful text read replaces the earlier one for search and quotes. A failed or partial earlier read is a no-confidence result and does not stay searchable, including when its words disagree with the later success.

## Reading

19. Course listing and the deadline read are the reads that are not limited to one course. A deadline read with a course list returns only those courses. Every other read stays inside one course.
20. A document, its history, its passages, its original file, and search require the course where the document is currently filed.
21. An unfiled file is visible on its save status screen and in the library inbox. It is absent from course reading, search, answers, and the assistant until the student files it.
22. A reference into another course returns no file and does not reveal that the other course has it.

## Extraction outcomes and course knowledge

Added on 2026-12-07 by Step 0 of `aidlc-docs/construction/plans/u-01-extraction-code-generation-plan.md` (M-05 Extraction, M-07 Knowledge; C-06, C-09, C-10). Rules 23–32 here are rules 3–12 of that plan.

23. A PDF whose pages all parsed is a `success`, and the read stays searchable. A page without a text layer is an omission named in the reason, not a passage. `partial` means the read stopped before the end, and a partial read is not searchable. If no page has a text layer, as in a scanned PDF, the read is `unsupported`, because reading it needs OCR, which is post-MVP.
24. A reader that cannot handle a format returns `unsupported` with a plain reason. Generated text never replaces the source's pixels or words.
25. A course fact cites a stored passage. A model draft that cites a missing passage, or gives a date that is not in that passage, is rejected.
26. Similar wording alone does not merge claims or settle authority. Capture time alone does not settle precedence. A student note does not override an instructor instruction.
27. An update affects only the claim it is about. A new assignment deadline does not erase the other syllabus facts.
28. A summary is a derived draft. It cites passages and never replaces them. A failed summary leaves the file and word search usable.
29. A filing suggestion names only a course the student already has. A course name taken from the source does not create a course.
30. Claims, summaries, and suggestions stay inside one course. Unfiled files get no summaries or claims.
31. The authority note on a document is a student label. The precedence view does not treat it as instructor authority.
32. A course move through the metadata route marks the moved document's facts and summary for rebuilding in the new course and removes them from the old course's view.

## Deadlines by date and keyword fallback

Added for [issue 29](https://github.com/lawrencegranda/INFO-5940-project/issues/29). These rules do not change how a fact is drafted.

33. A deadline read returns `deadline` and `exam-date` claims for every course the student has, or for the courses named in the request. `exam-place` stays on the conflicts read. The window is inclusive calendar days, and the library has no time of day. Today is not past. `include_past` defaults to false and applies only when `start` is absent. With no bounds, the window is today through the future. An end alone, with `include_past` false, is today through that day. `include_past` true and no bounds returns every saved deadline and exam date. `include_past` true and an end, with no start, returns every such date through that end. A start, with or without an end, runs from that day and ignores `include_past`, even when the start is in the past. Both bounds clip to that window.
34. A claim value that is not exactly one date is returned with the original text on every deadline read. It is not dropped, and it is not forced into the window. The parsed day uses the same date reading as the rule facts (`YYYY-MM-DD`, or one month-name date).
35. Keyword search tries every word first. A partial match is used only when that search finds nothing. A query whose words all match still returns those same hits. This is not semantic search, and it does not rank an embedding beside the keyword hits.
36. Ask as a harness reads only the courses the student selected. Omit that set and the read covers every course. The Ask screen sends that selection: all courses, one course, or a few. One message may need several reads. The model chooses the next read from deadlines, the file list, the passages of one known file, and keyword search. It cannot read a course outside the set. A claim cites a passage that was retrieved in that turn. A sentence no file said is marked as not from a file. The loop stops at four reads. The one-course Ask route is unchanged.

## Removal, saved before, and tokens

Added on 2026-12-13 by `aidlc-docs/construction/plans/u-01-remove-and-capture-followups-code-generation-plan.md` (approved by Iris; Lawrence reviews the library part, Safi the capture part).

37. The student can remove a saved file from the library. Removal takes the document and everything that belongs only to it, in one step: its places, every saved copy, text reads and passages, word-index entry, course facts, summary, jobs and notices. Other documents, courses and capture logs do not change, and a course with no files left still lists. An original file on disk is deleted only when no remaining copy uses the same bytes (rule 6 keeps one copy per set of bytes, so in practice the original goes with its document). The page asks first, names the file and how many saved copies go with it, and says it cannot be undone. There is no undo, and removing one copy while keeping the document is not offered. A read that finishes after its file was removed leaves nothing behind.
38. A stored save says what it did: the first save from this place, a new copy of a document already saved (rule 7), or the same bytes again with nothing changed (rule 6). The extension shows "Saved", "Saved a new copy" or "Already saved, nothing changed". When the extension opens on a page the library already has (same cleaned address), it says on which day it was last saved and in which course or the inbox.
39. A saved web page holds no login tokens. Before a page, or a ticked web page file, leaves the browser, its addresses lose the credential parameters that rule 1 removes from a saved address (including Canvas's `blob`), inline scripts are emptied, and any JSON Web Token left in an attribute is removed. Text, links and layout are kept. The saved "original" of a web page is therefore the page with its secrets removed, not its exact bytes; other files are kept byte for byte. Addresses the text reader lists are shown without their query.
40. The extension lists only items the student can see on the page. A frame, embed or object that is hidden, has no size, sits under `aria-hidden`, or is blank is not listed. An item's name never decides whether it is hidden. One Canvas file reached by its preview page, its download address or the current page is one row, saved by its download address. A file's type tag comes from the address that is saved, and from the link text only on a download route.

## Testable properties

Partial property-based testing applies to these properties when tests are written. Vitest and fast-check are the tools named in the NFR tech stack.

| Property                                          | Category    | Rule                                                                                                                                                                                                            |
| ------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Saved bytes read back as the same bytes           | Round-trip  | A stored version opened later returns the original bytes.                                                                                                                                                       |
| A second save of the same bytes keeps one version | Idempotence | Identical bytes do not add a version and do not change the first-saved date. Last confirmed moves to the later save.                                                                                            |
| A revised file keeps the older bytes              | Invariant   | Different bytes at the same address add a version. The older bytes remain readable.                                                                                                                             |
| Search follows the latest successful text read    | Invariant   | A failed or partial read is not searchable. A later success replaces it.                                                                                                                                        |
| Course boundary holds                             | Invariant   | A file filed in one course is not returned for another course. An unfiled file is not returned as course evidence.                                                                                              |
| Both thresholds gate a merge                      | Invariant   | Inside one course, overlap below X stays separate. Overlap of at least X merges only when semantic similarity is also at least Y. A missing or unconfident semantic score flags the pair and does not merge it. |
| A deadline window keeps today and drops yesterday | Invariant   | The default read includes today and excludes yesterday. `include_past` includes earlier days only when no start is set. A start day is kept even when it is in the past. An unparsed value is still returned. |
| Removal leaves exactly the others                 | Invariant   | Removing any subset of saved documents leaves every other document readable, with its bytes, text and word-index hits, and nothing of the removed ones. (Rule 37.)                                              |
| A scrubbed page keeps no token                    | Invariant   | Whatever the page, the HTML that is sent has no token parameter in an address and no JSON Web Token, and its text is unchanged. (Rule 39.)                                                                      |
| An all-words hit is stable                        | Invariant   | A query whose words all match returns the same hits after the partial-match fallback exists. The fallback runs only when the all-words search is empty.                                                            |

The pure threshold table is tested. The database path is not, because X and Y are still unmeasured and the running library does not take it. When X and Y are measured, add the store tests named in `tests/library/thresholds.later.test.ts`. Do not drop that file.

The capture log, the extension screen, and the library inbox have no property-based test of their own. They follow the rules above. No PBT properties are identified for screen layout.
