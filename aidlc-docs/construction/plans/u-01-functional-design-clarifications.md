# U-01 Functional Design — Follow-up Questions

These questions come from the December 3 answers. Questions A, B, and C are answered below. Question D is the remaining relevant question.

Each question below stands on its own. Write the choice on the line after `[Answer]:`.

## Question A

The student saves the same file again, and every byte matches the copy already in the library. The team said to keep that same saved file and update the date to today, because the student has confirmed that this copy is still current.

A saved file can show two dates. "First saved" is the day the bytes first arrived. "Last confirmed" is the latest day the student saved those same bytes again.

Which date changes on that repeat save?

A) Keep the first-saved date. Set last-confirmed to today. A quote from that file still refers to the same saved bytes.

B) Change the only date the student sees to today. Do not keep a separate first-saved date.

C) Other (please describe after [Answer]: tag below)

[Answer]: A

## Question B

A syllabus is saved from Canvas today. A month later the student saves a syllabus from a different place. It may be the same course document, it may have been revised, and the bytes may differ. The team wants this case handled explicitly. The newer save should be the one the student is shown as current. The same document can have two versions that were found in two places.

"Overwrite" can mean two different things. One deletes the older file. The other keeps the older file in history and shows the newer file as the current version.

How should the library handle that month-later save?

A) Show the student a question: "Is this the same syllabus?" A similar title or similar text can raise that question. Nothing is merged until the student says yes. If the student says yes, keep both files. The newer one is current, and the older one stays openable in the history.

B) Merge automatically when the title or text looks like the same syllabus. Delete the older file and keep the newer one.

C) Merge automatically, keep both files, and show the newer one as current. Tell the student afterward, so a wrong match can be split.

D) Keep them as two separate documents. Show a notice that they might be the same syllabus. Merge them only when the student explicitly links them.

E) Other (please describe after [Answer]: tag below)

[Answer]: C. The team also asked who decides that the later file is the same document.

## Question C

The team separated two places where a problem can appear.

The Chrome extension is involved while the page or file is being captured and brought into the library. A missing embed, a blocked page, or a file that never arrives is this kind of problem.

The library is involved after a file is safely stored. It can pull text out of the file, build word search, write a summary, or build meaning-based search. The team said those stored files can be retried in the library, and that indexing and summary problems are shown in the library rather than in the extension.

The remaining choice is where a text-extraction problem is shown. "Text extraction" means reading words out of a PDF or page that is already stored.

Where does the student see each problem?

A) The extension shows only capture and transfer problems, including a missing embed. After the file is stored, text extraction, word search, summary, and meaning search show their problems in the library. The student can press Retry in the library as many times as they choose. The extension does not show those later problems.

B) The extension shows capture problems and also text-extraction problems. Word search, summary, and meaning search show their problems only in the library. The student can press Retry in the library as many times as they choose.

C) Other (please describe after [Answer]: tag below)

[Answer]: A. Text extraction stays out of the Chrome extension because it can be slow. The extension returns quickly, extraction runs in the background, and the student continues. A text-extraction problem is shown later in the library.

## Question D

A syllabus is saved from Canvas. A month later the student saves a syllabus from a different place, and the bytes are not the same. The team chose to merge them automatically, keep both files, show the newer one as current, and tell the student so a wrong match can be split.

Identical bytes are already the same saved file, from any place. The same cleaned address with different bytes is already a new version of that page. This question is only the remaining case: different place, different bytes.

Text extraction runs in the background, so the words inside the file may not be known at the moment the extension finishes saving.

Who decides that these two files are the same document?

A) Only inside the same course. After background text extraction, the library compares the extracted words. If they are nearly the same, it merges the files automatically. No model makes that decision. The student is told afterward and can split a wrong match. If the words are only loosely similar, the library leaves them separate and can show a suggestion for the student to confirm.

B) A local model decides they are the same document, including when the words are only loosely similar. That decision merges them automatically inside the same course. The student is told afterward and can split a wrong match.

C) A local model may also merge files from different courses.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Nearly the same uses two thresholds, measured later. Literal overlap below X stays separate. Literal overlap of at least X and semantic similarity of at least Y merges automatically. A confident semantic score below Y stays separate. If the semantic score is missing or not confident, the library flags the pair for a manual decision and does not merge on keywords alone.
