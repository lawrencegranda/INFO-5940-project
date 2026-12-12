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

Added at Step 0 of `aidlc-docs/construction/plans/u-01-library-screens-code-generation-plan.md`, approved by Lawrence on issue 14 on 2026-12-07. Rules 10 and 11 follow his later directions on the same issue. Rules 2, 3, 10, and 12 were revised on 2026-12-09 after Iris reviewed the inbox, and rule 13 was added the same day after she reviewed the import screen. Rules 14 to 22 were added on 2026-12-10 after Iris reviewed five course page mockups; the design and its reasons are in `course-page-journey.md`. These rules cover the library page at `http://127.0.0.1:4310/`: import, filing, metadata correction, history, and Ask, which the sections above do not design.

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
14. Every screen of the library page shares one frame. A dark navigation panel holds the app name, Import, Inbox, Courses, and Ask, the student's courses, and the theme switch. The main area is light. Some pages add a tinted side panel for secondary things. On a phone the navigation panel becomes a top bar with the four screens, the course list moves into the Courses page, and the side panel moves below the main area. The navigation keeps its `nav-{screen}-link` test ids. Added 2026-12-10.
15. The theme switch offers Auto, Light, and Dark. Auto follows the system setting. The choice is kept in the browser's local storage and applied before the page draws, so the page never flashes the other theme. Changing theme changes colours at once, with no fade. On a phone the switch sits behind a "Theme" button that shows the current choice. Added 2026-12-10.
16. Each course gets one of six course colours and keeps it: the page saves each course's colour in the browser's local storage, so adding or removing a course never changes another course's colour. A new course gets the colour that the fewest current courses use, the lowest on a tie, so the first six courses get six different colours. The colour appears only as a small mark next to the course name or as the tint behind an item's icon, always together with the course name. It is never used on text and is never the only way to tell courses apart. Added 2026-12-10; colours kept per course 2026-12-10 after Iris's review.
17. "Coming up" lists deadlines, exam dates, and exam places from the conflicts route, grouped by day under three tabs: This week (today to Sunday), Next week (Monday to Sunday), and Later. Each row shows the item's name, "Due" or a bold "Exam" with its place, and where it is written ("In Canvas", "In Canvas and Ed", "In an imported file"); the whole row opens the item's check page. On the Courses page it covers every course and names each item's course. An empty tab says nothing is due and links the next item with its date. Past dates are behind "Show past dates". The note under the list says only dates written in saved files are shown. The page invents no item and no date, and never says "new" or "announced". Added 2026-12-10.
18. An item whose saved files give different dates is listed above "Coming up", soonest first, three at a time with "Show all", and its rows in "Coming up" say "your files differ" with the problem icon. Its check page shows each date as a column with every file that gives it, the file's quote, where and when it was saved, "Open your saved copy", and "Open on <site>" for a web file. The page never picks one of the dates. An item whose files agree shows the date with how many files give it. Added 2026-12-10.
19. Item names come from the library's subject keys. Hyphens become spaces, known compound words keep their hyphen ("check-in"), and common short forms are spelled out ("ps-3" becomes "Problem set 3"). Any other key is shown as it is, so no name is invented. Added 2026-12-10.
20. Anything on the library page that expands can collapse again with the same control, and the control's text and `aria-expanded` say which way it goes. Added 2026-12-10.
21. Pages appear at once, with no entrance animation, because students move between them often. Only two things move: the tab underline slides to the chosen tab (200 ms), and pressed rows, cards, and buttons scale down slightly. The underline is placed without moving when a page first draws. With reduced motion, neither moves. Added 2026-12-10. Two exceptions on the Ask screen, added 2026-12-11 after Iris's review (rule 23): three small dots fade in turn while a question waits, and the empty question box types an example question. Neither claims a step or progress. With reduced motion the dots stand still and the example is shown without typing.
22. A course's side panel shows its four newest files and a link to all files. The files page lists every file in the course, newest first, with the word search over names and read text. A saved file page shows the saved copy (with screen rule 8 for originals), where it came from, "Open on <site>" for a web file, Download, and a side panel with the dates found in that file (each opens its check page) and the saved copies as one list, the copy on screen marked with a check. Added 2026-12-10.
23. The Ask screen (Step 10, revised 2026-12-11 after Iris's review of the first build and three mockups) is one question and one result, not a chat. One question box holds the course picker, the question, and Ask, so they share one width; Enter asks, Shift+Enter starts a new line, and Enter while an input method is composing (Chinese, Japanese) does nothing. The box is not sticky. While the box is empty it shows example questions made only from the course's own assignments and exams (rule 17's items), worded so the course's word search can find them ("Assignment 2 due" only when a file says "due"); it types each one, holds it, and pauses before the next, and stops while the student types. Tab fills in the example shown, and only while the box is empty; otherwise Tab moves focus as usual. The result is grouped: the "dates differ" line (rule 18) just above, then one card with the question asked as its header and the answer, or what happened instead, below it, then one list of sources with a row per file. Small gaps inside a group, large gaps between groups. "Ask another question" after the result moves focus back to the box. Other courses with a question are named under the box as Waiting or Answered.


24. Ask scope picker (2026-12-12, approved U-01 follow-up on draft PR #38): one compact disclosure shows All courses, the single course short name with its colour mark, or N courses selected. The popover has a native select-all checkbox (mixed for partial selections) and equal checkbox rows with course marks; no course is primary. The last selected course cannot be removed. Changes keep the popover open; Escape restores trigger focus, outside pointer or the trigger dismisses. Scroll internally when needed; reuse theme tokens and 44 px controls. First unscoped Ask visit defaults to all; later visits restore the valid last scope within the session. Explicit deep links preserve their course set, missing selections require a new explicit choice, and drafts/pending/results remain separate by canonical set. No model or route changes. Implementation awaits integrated verification and review.
