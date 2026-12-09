# U-01 Screens Touched by Saving and Reading

**Stage:** Construction / Functional Design
**Unit:** U-01 Local Course Copilot
**Status:** Ready for team review. This covers the screens decided in this slice. It does not design the rest of the library UI.

## Extension save status

The extension shows the result of bringing a page or file into the library.

- A saved wrapper and a missing embed are shown as separate rows.
- A missing embed shows the browser reason.
- A transfer tries twice. The extension shows the failure after both tries fail.
- The extension does not show text-extraction, word-search, summary, or meaning-search progress. Those run after the file is stored, and the student can leave the page.

The extension sends a cleaned address and the captured bytes. It does not decide whether a revised file from another site is the same document.

## Library inbox

The inbox lists every saved file that is not yet filed in a course. The same file also remains on its own save status screen. Inbox items are not search results and are not available to answers or the assistant.

Filing a file in a course removes it from the inbox and makes the course rules apply.

## Library job status

For a stored file, the library shows text extraction, word search, summary, and meaning search. A job tries twice, then shows the problem here. The student can retry a job from this screen as many times as they choose.

Search uses the latest successful text read. A failed or partial read is not shown as a quotable passage.

## Same-document notice

When the library merges a later file from another place, it tells the student in the library. The notice says the newer version is current and the older file remains in the history. The student can split the match. When literal overlap is at least X and the semantic score is missing or not confident, the library shows a flag. The student decides whether the files are the same. The flag does not merge them. Overlap below X, and a confident semantic score below Y, produce no prompt.

## Course reading

Course reading, search, and answers show documents filed in the selected course. They show the current version and can open older versions. They do not show unfiled files or another course's files.

## Library page screen rules

Added at Step 0 of `aidlc-docs/construction/plans/u-01-library-screens-code-generation-plan.md`, approved by Lawrence on issue 14 on 2026-12-07. Rules 10 and 11 follow his later directions on the same issue. Rules 2, 3, 10, and 12 were revised on 2026-12-09 after Iris reviewed the inbox, and rule 13 was added the same day after she reviewed the import screen. These rules cover the library page at `http://127.0.0.1:4310/`: import, filing, metadata correction, history, and Ask, which the sections above do not design.

1. The import screen shows one result row per file. A file that stored nothing shows the library's reason and is not listed in the inbox.
2. A job label never says done unless that job's status is `succeeded`. A succeeded text read says "Ready to search"; other succeeded jobs say "Done". `pending` says "Waiting". `failed` says "Couldn't read" and `unsupported` says "No text found"; both show the library's reason and a "Try again" button. Status is shown as text with an icon, never by colour alone.
3. The saved date is shown as "Saved". "Saved again" is shown only when the same copy was saved again on a later day. An unknown date says unknown. A capture date is not shown as proof that the course website still says the same thing.
4. The metadata form sends every field every time, with the revision it was loaded from. A 409 does not overwrite the newer edit. The form reloads the newer values and tells the student.
5. A course screen shows only what that course's routes return. A not-found read shows "Not in this course" and says nothing else about the file.
6. Ask keeps the draft, pending request, result, and error per course while the student moves between screens. A response is applied only if its course and request id match that course's latest request. A question in course A never changes course B. A page reload clears Ask; nothing about Ask is saved.
7. The Ask screen does not offer save, edit, retry, or file actions inside an answer.
8. An original shown as HTML is in a sandboxed frame with scripts off.
9. A same-document notice shows a disabled Split button labelled "Not available yet" until a split route exists.
10. The inbox chooses a file's course with one dropdown of the student's courses, ending with "New course…". The library's filing suggestion is asked for the selected file only, once per version, and a `suggested` course is preselected and marked as suggested. The student can keep it, pick another course, or name a new one; the button "Add to <course>" files through the metadata route, and nothing is filed without that click. Every other suggestion result leaves the dropdown unselected with a short note, and a `rejected` result also shows its error. A new course's id is made from its name and is never empty, `.`, `..`, taken, or holding a control character.
11. Course search tells "no match" apart from "search is not available". An `ok` result with no hits says nothing matched. An `index_unavailable` result says search cannot be read right now and offers the course's document list instead.
12. The inbox lists files in three groups: "Couldn't read", "Still reading", and "Ready to add". Each row shows the file's name and one short line; the selected file's dates, course choice, and text status are shown in one details panel. Up and Down move through the list.
13. The import screen has "Add to" (a course, a new course, or the inbox), a full-width area for dropping files or folders with a "Choose files" button, and the results below it. Each result row shows the file's name and one line: a dropped folder's path first, then where the file went or the library's reason. An import of 10 files or fewer is one list with problems first. A larger import adds status filters (All, Not saved, Saved, Already saved) with counts, a name search, and groups that open and close; each group shows five rows and "Show all", and one filter shows 50 rows at a time. A summary line says how many files were saved, already saved, and not saved. "Stop" marks files not sent yet, and "Try all again" sends every file that was not saved. If the library stops answering, the import stops and says how many files were not sent. Added 2026-12-09 after Iris reviewed the import screen.
