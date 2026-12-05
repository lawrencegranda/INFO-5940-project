# U-01 Library Slice

**Stage:** Construction / Code Generation
**Unit:** U-01 Local Course Copilot
**Status:** The twelve library steps are in the handoff commit on `construction/01-functional-design`. No pull request to `main` is open.

| File                         | Rules it carries                                                                                                                                                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/library/domain.ts`      | Course, web or remembered local place, save input, and the unmeasured similarity thresholds.                                                                                                                                                                          |
| `src/library/rules.ts`       | Same bytes stay one version. Changed bytes at the same place add a version and keep the older bytes. Search uses the latest successful text read. A read requires the filed course. A merge needs both thresholds. A missing score does not merge. A job tries twice. |
| `src/library/store.ts`       | `data/library.sqlite` and `data/originals/`. Empty bytes are logged and not stored. Identical bytes refresh the last-confirmed date.                                                                                                                                  |
| `src/library/course-gate.ts` | Course listing needs no course. History, the original file, and a scan of stored text require the filed course. An unfiled file stays out of that scan.                                                                                                               |
| `src/library/jobs.ts`        | After the save returns, a job calls the extraction handoff. It tries twice, then records the failure. The student can retry it. The default handoff says extraction is not connected. No PDF parser and no model call.                                                |
| `src/library/server.ts`      | `127.0.0.1` port 4310. Save, inbox, course list, course read, history, original, stored-text scan, job status, and retry. Another course gets the same not-found response as a missing file.                                                                          |
| `src/library/main.ts`        | Creates `data/` and starts the library. If port 4310 is taken, it prints that reason and exits.                                                                                                                                                                       |
| `tests/library/`             | Example tests and separate fast-check property tests. The seed is `20261205` unless `FAST_CHECK_SEED` is set.                                                                                                                                                         |

This slice does not build the Chrome extension, the screens, a PDF parser, the word index, a semantic-score service, metadata correction, or Ask. A scan of the latest successful text is not the word index. Xiaolong writes that index in his own plan.

X and Y are unmeasured, so this library does not merge or flag a pair. When those numbers are measured, the database tests in `tests/library/thresholds.later.test.ts` have to be written. The pure threshold table is already tested.
