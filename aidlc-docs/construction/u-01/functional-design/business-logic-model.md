# U-01 Business Logic — Save, Version, and Read

**Stage:** Construction / Functional Design
**Unit:** U-01 Local Course Copilot
**Status:** Ready for team review. The rules are in [business-rules.md](business-rules.md). The objects are in [domain-entities.md](domain-entities.md). The screens touched by this slice are in [frontend-components.md](frontend-components.md).

## What this slice does

A student saves a page or file. The library keeps the original bytes, decides whether they belong to a file it already has, reads the text in the background, and lets the student search a file only after it is filed in a course.

The Chrome extension captures the page and delivers the file. The library stores it, reads it, indexes it, and shows later problems.

## Save flow

```mermaid
flowchart TD
    Save["Save arrives"]
    Bytes{"File bytes arrived"}
    SameBytes{"Bytes match a saved version"}
    SamePage{"Same cleaned address or remembered file"}
    Compare["After background text read, same course"]
    Keyword{"Literal overlap"}
    Semantic{"Semantic score"}
    Confirm["Keep that version and set last confirmed to today"]
    NewVersion["Add a new version and make it current"]
    Separate["Keep a separate document"]
    Flag["Flag for the student to decide"]
    Missing["Store nothing and record the browser reason"]
    Save --> Bytes
    Bytes -->|no| Missing
    Bytes -->|yes| SameBytes
    SameBytes -->|yes| Confirm
    SameBytes -->|no| SamePage
    SamePage -->|yes| NewVersion
    SamePage -->|no| Compare
    Compare --> Keyword
    Keyword -->|"below X"| Separate
    Keyword -->|"at least X"| Semantic
    Semantic -->|"at least Y"| NewVersion
    Semantic -->|"below Y"| Separate
    Semantic -->|"missing or not confident"| Flag
```

**Text alternative:** If no bytes arrived, store nothing and keep the browser's reason. If the bytes match a saved version, keep that version and set last confirmed to today. If the bytes differ but the cleaned address or remembered file is the same, add a new version. If the place is different, wait until background text extraction finishes. Inside the same course, overlap below X stays separate. Overlap of at least X merges only when semantic similarity is also at least Y. A confident semantic score below Y stays separate. A missing or unconfident semantic score flags the pair for the student and does not merge it.

## Capture

The extension sends each selected item with its own result. A Canvas page that wraps an embedded PDF produces two results when the PDF does not arrive: the page can be saved, and the PDF is reported missing with the browser's reason. Login tokens are not stored.

The extension tries a failed transfer twice. If both tries fail, it tells the student. Once a later try stores the file, the earlier failure is not kept on screen. A log may keep it.

## Background work

After the bytes are stored, the extension is finished. The library reads the text, builds word search, and may write a summary or a meaning index. Those jobs also try twice before the library shows a problem. The student can retry them from the library.

Search uses the latest successful text read. If the first read stops halfway through a PDF and a later read finishes, quotes come from the later read only.

## Same document from two places

Identical bytes are the same version even when the second save comes from a new address. Last confirmed becomes today, and the new place is remembered.

A revised syllabus from a different address is not decided by the extension. The library waits for the text read, then applies the X and Y thresholds inside the same course. Overlap below X stays separate. Overlap of at least X and semantic similarity of at least Y makes the new file the current version and keeps the older file in history. The student is told and can split that match. A confident semantic score below Y stays separate. If the semantic score is missing or not confident, the library flags the pair and waits for the student. Threshold numbers are chosen later by measurement.

## Course reading

The inbox and the save status screen show an unfiled file. Course search, answers, and the assistant do not. After the student files it, reads check that course. A request for another course's file returns nothing about that file.

## Deadlines by date

Issue 29. The read uses facts the library already stored. It does not draft new facts and does not call a model.

```mermaid
flowchart TD
    Read["Deadline read"]
    Courses{"Named courses exist"}
    Missing["Not found"]
    Start{"start is set"}
    FromStart["From that day, ignore include_past"]
    Past{"include_past and no end"}
    Every["Every deadline and exam date"]
    FromToday["From today, or through end when include_past"]
    Split{"Value is exactly one date"}
    Keep["Item in the result"]
    Aside["Unparsed item, original text kept"]
    Read --> Courses
    Courses -->|no| Missing
    Courses -->|yes| Start
    Start -->|yes| FromStart
    Start -->|no| Past
    Past -->|yes| Every
    Past -->|no| FromToday
    FromStart --> Split
    Every --> Split
    FromToday --> Split
    Split -->|yes| Keep
    Split -->|no| Aside
```

**Text alternative:** With no course list, the read covers every course. A named list covers only those courses, and an unknown course is not found. `include_past` defaults to false and matters only when no start is given. No bounds means today through the future. An end alone means today through that day, or every date through that day when `include_past` is true. No bounds and `include_past` true means every deadline and exam date. A start runs from that day and ignores `include_past`. Both bounds clip to that window. Today is not past. A value that is exactly one date is kept when that day is inside the window. A value that is not exactly one date is returned with its original text and is not dropped. Exam places stay on the conflicts read. Documents whose facts are not built yet stay on the result.

The quote on the item is the passage. Opening more of the file is a separate keyword search for the assignment's name, then a fetch of those hits. The passage number on the fact is not that fetch reference.

## Keyword fallback

Issue 29. Search still requires every word first. Only an empty all-words result may add a ranked partial match. A query that already matches keeps those hits. Ask, the files page, and the MCP search all use that same search. No embedding is consulted.

## Testable properties

The property table is in [business-rules.md](business-rules.md). It covers byte round-trip, identical-save idempotence, retained older versions, latest-success search, the course boundary, the two-part similarity rule, the deadline window, and the stable all-words search.
