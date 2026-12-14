# Unit Test Execution

**Scope:** The library slice. Run this from the repository root.

## Run the tests

### 1. Execute the suite

```bash
npm test
```

Property tests log `fast-check seed 20261205` unless `FAST_CHECK_SEED` is set. To repeat a run:

```bash
FAST_CHECK_SEED=20261205 npm test
```

### 2. Result of the run on 2026-12-05 at 16:54 local time

- **Command:** `npm test`
- **Node:** 22.23.3
- **Passed:** 21
- **Todo:** 2
- **Failed:** 0
- **Files:** 7 passed, 1 skipped
- **Coverage:** Not measured. This run did not produce a coverage percentage.
- **Report:** Printed in the terminal. Vitest did not write a report file.

The two todo tests are `tests/library/thresholds.later.test.ts`. They wait until X and Y are measured.

### 3. When a test fails

1. Read the failing test name in the terminal output.
2. Fix the library code or the test.
3. Run `npm test` again.
4. Keep the fast-check seed from the failure so the same case can be repeated.

## Deadline read, 2026-12-12

`npx vitest run tests/library/deadlines.example.test.ts` runs the nine deadline cases. The full `npm test` on `lawrence/deadlines` reported 690 passed and 2 todo. The two todo tests are still `tests/library/thresholds.later.test.ts`. Coverage was not measured.

## Ask buddy (Mochi), 2026-12-13

`npx vitest run tests/ui/mochi.example.test.tsx tests/ui/ask.example.test.tsx` runs the 10 Mochi cases and the 18 Ask screen cases (15 existing, unchanged, and 3 for Mochi): 28 passed. `FAST_CHECK_SEED=20261205 npm test` on `iris/ask-buddy` at `383d93d`: 78 files, 805 passed, 0 failed, Node 22.22.3. The run prints happy-dom's "Iframe page loading is disabled" message during the extension tests; no test fails, and Mochi adds no iframe. Coverage was not measured.

## Integrated Construction Candidate, 2026-12-14

`npm test` on `construction/01-functional-design` (`92d2cd8`) with Node `v22.23.3` / npm `10.9.9`: `78` test files passed, `832` tests passed, `0` failed, `0` todo (`10.62s`), including PR #50 Ask hardening and PR #52's `tests/ui/remove.example.test.tsx` mount-effect synchronization fix. Coverage was not measured.

## Post-Integration `main` (`d1ed000`), 2026-12-14

`npm test` on `main` (`d1ed000`, Vitest `5.1.2`) with Node `v22.23.3` / npm `10.9.9`: `79` test files passed, `874` tests passed, `0` failed, `0` todo (`10.23s`), covering PRs #55–#59 regressions. Coverage was not measured.
