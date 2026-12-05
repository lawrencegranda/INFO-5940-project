# U-01 NFR Requirements

**Stage:** Construction / NFR Requirements
**Unit:** U-01 Local Course Copilot
**Status:** Approved on 2026-12-04. This applies NFR-01 through NFR-07 to the save, version, extraction, and course-reading design. It does not add a cloud service or a numeric latency target. A later module adds a new quality constraint to this folder. It does not redo these requirements.

## Scalability

The library serves one student on one laptop. A course can hold the files that student saves. There is no concurrent multi-user load, no extra server, and no capacity trigger. Saving one page, including its embedded files, is the work the extension must finish before it returns.

## Performance

The extension's response ends when the file bytes are stored or the transfer has failed twice. Text extraction, word search, summary, meaning search, and the same-document comparison run afterward in the library. The student can keep using the browser while those jobs run.

No millisecond budget is set in this stage. NFR-07 requires a later smoke test of the local model and the laptop. X and Y, the literal and semantic thresholds, are also chosen by that measurement.

## Availability

Saved files, keyword search, and manual filing remain available after the application restarts and while a local model is unavailable. A missing semantic score does not block the save. It flags a possible same-document match only when literal overlap is already at least X.

There is no hosted standby, no failover cluster, and no recovery-time target beyond the local files remaining readable.

## Security

The extension removes login tokens and session parameters before a web address is stored. A capture stores only the selected page or file. Text from a page is untrusted data and cannot grant a library action.

Course search, answers, and the assistant see a file only after it is filed in that course. A request for another course returns nothing about the hidden file. Secrets are not written into the repository or the design documents.

## Reliability

A capture transfer tries twice. A library job tries twice. The second failure is shown to the student: transfer failures in the extension, and extraction, search, and summary failures in the library. The student can retry a stored file's library jobs.

An earlier failed save is not kept on screen after a later save stores the file. A log may keep it. Search uses the latest successful text read.

## Maintainability

Example tests cover the concrete save stories, including a missing embed, an identical re-save, a revised file, and a cross-course denial. Property tests cover byte round-trip, identical-save idempotence, retained older versions, the latest successful text read, the course boundary, and the X/Y merge rule. The property framework is fast-check, run by Vitest. A failing property's shrunk example becomes an example test when it is found.

## Usability

The extension shows each captured item and the browser's reason when an embed has no bytes. The library inbox lists files that are not yet in a course. A same-document flag appears only when literal overlap is at least X and the semantic score is missing or not confident. The student decides that flag. Overlap below X, and a confident semantic score below Y, stay silent.

## Quality attributes carried forward

| Requirement                      | How this unit meets it                                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| NFR-01 Local-first               | One laptop, SQLite, and local files. No cloud account.                                                      |
| NFR-02 Boundaries                | Cleaned addresses, explicit capture, course-scoped reads, untrusted page text.                              |
| NFR-03 Traceable evidence        | First-saved and last-confirmed dates, retained older versions, quotes from the latest successful text read. |
| NFR-04 Honest status             | Missing embeds keep the browser reason. Library jobs show their own failures.                               |
| NFR-05 Works without optional AI | Files and keyword behavior remain when semantic similarity cannot run.                                      |
| NFR-06 Repeatable tests          | Vitest examples and fast-check properties.                                                                  |
| NFR-07 Demo cost                 | Local jobs only. No paid model is required to save or search by words.                                      |
