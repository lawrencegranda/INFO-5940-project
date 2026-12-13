# Build and Test Summary

**Run:** 2026-12-05, local time 16:54, on this laptop.
**Scope:** The U-01 library slice in the working tree. The other modules are not built. This is not a full-product Build and Test.
**Operations:** Not started.

## Build status

- **Tools:** Node.js 22.23.3, npm 10.9.9, TypeScript `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** `npm run typecheck` exited 0 and printed nothing.
- **Test command:** `npm test` exited 0.
- **Artifacts:** No compiled `dist/` output. Runtime data would appear under gitignored `data/`.
- **Warning seen:** `ExperimentalWarning: SQLite is an experimental feature`.
- **Source location:** Local working tree. Not in remote commit `5fda531`.

## Test execution summary

### Unit tests

- **Total counted by Vitest:** 23
- **Passed:** 21
- **Todo:** 2
- **Failed:** 0
- **Coverage:** Not measured
- **Status:** Pass, with two deferred todo tests

### Integration tests

- **Scenarios run:** 2, inside `tests/library/server.example.test.ts`
- **Passed:** 2
- **Failed:** 0
- **Status:** Pass for the library HTTP path. Extension, screens, extraction, model, and the coding-assistant connection were not run.

### Performance tests

- **Status:** Not applicable. No numeric target exists.

### Additional tests

- **Contract tests:** Not applicable. One local process.
- **Security tests:** Not run. The security baseline is disabled.
- **End-to-end tests:** Not run. The Chrome save, the screens, and Ask are not built.
- **Property tests:** Included in the 21 passed tests. Seed `20261205`.
- **Deferred:** `tests/library/thresholds.later.test.ts` stays todo until X and Y are measured.

## Overall status

- **Library slice tests:** Pass
- **Whole product:** Not built, so not tested
- **Operations:** Not started
- **Ready for Operations:** No

## Local live check

On 2026-12-05 the library was started on `http://127.0.0.1:4310` and then stopped. A save returned 201 and stored the bytes. Course listing returned INFO 5940. A read for another course returned 404 `{ "found": false }`. The background job finished as failed with `Text extraction is not connected yet.` The temporary files were deleted.

A live save from Canvas, Gradescope, or Ed was not run. The Chrome extension is not built.

## INFO 5940 checklist at this gate

- The summary above is this run, including the SQLite warning and the two todo tests.
- README setup on a fresh laptop, the video, and the peer evaluation are later submission items. They were not part of this run.

## Deadline read, 2026-12-12

**Scope:** `GET /deadlines` on `lawrence/deadlines`. Not a full-product Build and Test. Xiaolong's keyword fallback and Safi's MCP tools for this issue are not in this run.

- **Tools:** Node.js 22.23.3, npm 10.9.9, `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** exited 0.
- **`npm test`:** 690 passed, 2 todo, 0 failed. The two todo tests are still the unmeasured X and Y thresholds.
- **Deadline cases:** 9 passed, including every course, one course, a course with no deadlines, a library with no courses, and an unknown course.
- **Warning:** `ExperimentalWarning: SQLite is an experimental feature`.
- **Performance, security, and end-to-end:** Not run. The security baseline stays off.
- **Ready for Operations:** No. Operations has not started.

## Ask buddy (Mochi), 2026-12-13

**Scope:** Mochi on `iris/ask-buddy` at `383d93d` (PR 47, stacked on PR 32). Not a full-product Build and Test, and not the shared run for the integrated submission candidate.

- **Tools:** Node.js 22.22.3 (the team's 22.23.3 is not installed here), npm 10.9.8, `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** exited 0. **Builds:** `build:ui` and `build:extension` passed.
- **`npm test`:** 78 files, 805 passed, 0 failed (`FAST_CHECK_SEED=20261205`). Mochi and Ask files alone: 28 passed.
- **Browser check:** built page with the test library's fake model, light and dark, 1024 px and 375 px, every Mochi moment.
- **Not run:** reduced motion in a browser; a real local-model answer; performance, security and end-to-end beyond the above. The security baseline stays off.
- **Ready for Operations:** No. Operations has not started.
