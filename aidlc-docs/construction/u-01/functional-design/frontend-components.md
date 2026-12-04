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
