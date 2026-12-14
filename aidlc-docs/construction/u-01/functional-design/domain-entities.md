# U-01 Domain Entities — Save, Version, and Read

**Stage:** Construction / Functional Design
**Unit:** U-01 Local Course Copilot
**Slice:** Saving files, versions, text extraction, retry, and course reading
**Status:** Ready for team review. This describes business objects, not a database.

## Course

A course is the student's filing boundary. Search, answers, and the coding assistant see a file only after it is filed in a course.

## Source place

A source place is where a file was found.

- A web place is the cleaned page address. The browser extension removes the login token, the `#comment`, and other session parameters before the save. The library stores that cleaned address and compares it exactly.
- A local place is the file the library remembered on the first import. The display name is a label. Many courses can contain a file named `syllabus.pdf`, so the name alone is not the place.

One document may be found in more than one place.

## Document

A document is one course item, such as one syllabus. It has one or more versions and one or more source places. It belongs to a course only after the student files it.

## Version

A version is one saved copy of the original bytes. The bytes are kept. A later version does not erase an earlier one.

| Date           | Meaning                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| First saved    | The day these bytes first arrived. A repeat save of the same bytes does not change it.              |
| Last confirmed | The latest day the student saved these same bytes again. That save shows the copy is still current. |

## Text read

A text read is one attempt to pull words out of one version. The student-facing result keeps the latest successful read only. An earlier failed or partial read is not searchable. Passages belong to that latest successful read.

## Passage

A passage is one quotable piece of text from the latest successful read, plus its location. A location may be a character range or a PDF page. Search and answers cite a passage so the student can open that spot in the saved file.

## Capture log

A capture log is an internal record that a save stored nothing, and why. It is not shown as history after a later save succeeds. The visible result is the successful save.

## Unfiled item

An unfiled item is a saved file the student has not placed in a course. It appears on that save's status screen and in one library inbox. It is absent from course reading, search, answers, and the assistant.

## Course reference

A course reference is the course plus the document, version, text read, and passage. It is valid only while that document is filed in that course. A reference does not open another course's file.

## Deadline item

A deadline item is one current claim about a deadline or an exam date, read for issue 29. It is not a new stored object. It is a view of a fact the library already saved. The read covers every course unless the request names a course list. Each item names its course.

| Field | Meaning |
| --- | --- |
| Course | The course the fact belongs to. |
| Subject | The fact's subject, such as `assignment-2:deadline` or `midterm:exam-date`. |
| Date text | The value as stored. |
| Parsed day | `YYYY-MM-DD` when the value is exactly one date. Otherwise the item is unparsed. |
| Quote | The passage text stored with the fact. |
| Standing | `applies` or `conflict`, from the precedence view. An applying subject's other files with the same date are included. Competing claims in a conflict are included. A claim an update already replaced is not. |
| Source | The document, the version, and the passage number in that version. That number is not the reference `fetch_passages` accepts. |

A deadline read also lists documents whose text was read and whose facts are not built yet. An exam place is not a deadline item.
