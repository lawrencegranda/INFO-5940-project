# U-01 NFR Design Patterns

**Stage:** Construction / NFR Design
**Unit:** U-01 Local Course Copilot
**Status:** Approved on 2026-12-04. These patterns apply the approved NFR requirements to the save, version, and course-reading design. A later module adds a new constraint here. It does not replace these patterns.

## Durable save, then background work

The extension stores the original bytes, or reports that both transfer tries failed. It returns at that point. Text reading, the word index, summaries, and the same-document comparison run in the library afterward. The student can keep using the browser.

This is the performance pattern. There is no millisecond target. The split itself is the requirement: the extension does not wait for extraction or similarity.

## Two tries, then a visible failure

A transfer tries twice in the extension. A library job tries twice in the library. The second failure is shown where that work belongs. The student can retry a stored file's library jobs as many times as they choose.

The original bytes are not deleted when a later job fails. A failed save that stored nothing does not stay on screen after a later save succeeds. A log may keep it.

## Semantic score is optional

Same-document comparison for different bytes waits until the text read finishes, and it runs only inside one course.

| Literal overlap | Semantic score           | Result                                              |
| --------------- | ------------------------ | --------------------------------------------------- |
| Below X         | Any                      | Keep the files separate                             |
| At least X      | At least Y               | Make the newer file current and keep the older file |
| At least X      | Confident and below Y    | Keep the files separate                             |
| At least X      | Missing or not confident | Flag the pair for the student                       |

X and Y are measured later. The library does not call a paid service to fill a missing score. A usable numeric score is compared with Y. "Not confident" means there is no usable score. An interrupted background job stays unfinished in the library until the student retries it.

## Course gate

Course listing is the only read that is not limited to one course. Search, answers, history, and the original file require the course where the document is filed. An unfiled file stays on its status screen and in the inbox. A request for another course returns nothing about the hidden file.

Page text is data. It cannot start a save, change a course, or merge two files.

## One local library

The library is one Node process on the student's laptop, with SQLite and the original files. There is no second instance, no hosted queue, and no shared cache. Restarting the application leaves the stored files and the word index available. Jobs that were still running can be retried by the student.
