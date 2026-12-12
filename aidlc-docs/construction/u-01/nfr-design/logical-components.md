# U-01 Logical Components

**Stage:** Construction / NFR Design
**Unit:** U-01 Local Course Copilot
**Status:** Ready for team review. These are local parts of one library. They are not separate hosted services.

```mermaid
flowchart TD
    Extension["Extension transfer"]
    Store["Original store"]
    Jobs["Local background jobs"]
    Words["Word index"]
    Score["Semantic score"]
    Gate["Course gate"]
    Read["Course reading"]
    Extension --> Store
    Store --> Jobs
    Jobs --> Words
    Jobs --> Score
    Store --> Gate
    Words --> Gate
    Gate --> Read
```

**Text alternative:** The extension stores original bytes. Background jobs build the word index and, when a comparison is needed, a semantic score. Course reading uses the stored file and the word index, and it passes through the course gate. The semantic score is not required for ordinary reading.

| Component             | What it does                                                                                                       | When it fails                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Extension transfer    | Cleans the web address, sends the selected page or file, and returns when the bytes are stored or both tries fail. | The extension shows the browser reason. A missing embed is its own row.                                                                    |
| Original store        | Keeps the bytes, the first-saved date, and the last-confirmed date. Identical bytes stay one version.              | The save is not shown as stored. A later successful save can replace that visible failure. A log may keep the first failure.               |
| Local background jobs | Reads text, updates the word index, and may write a summary or meaning index after the save has returned.          | Each job tries twice, then the library shows the problem. The student can retry it. The stored file remains.                               |
| Word index            | Supports word search from the latest successful text read.                                                         | Search can report that the index is not ready. The original file remains readable.                                                         |
| Semantic score        | Compares two files inside one course after their text has been read.                                               | A missing or unconfident score flags the pair when literal overlap is at least X. It does not merge the files and does not block the save. |
| Course gate           | Allows course listing without a course. Every other read checks the filed course.                                  | Another course's file is not returned. An unfiled file stays in the inbox and on its status screen.                                        |
| Course reading        | Shows the current version and can open older versions, search, and answers for the selected course.                | It shows the library job problem or the same-document flag. It does not show extension transfer details.                                   |

No component is a hosted queue, a shared cache, a load balancer, or a second database. SQLite and the local files are the store. Vitest and fast-check test the rules. They are not part of the running library.
