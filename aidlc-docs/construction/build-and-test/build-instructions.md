# Build Instructions

> **Historical slice (2026-12-05).** This document records the first U-01 library slice, when only `src/library/` existed. The full product has since shipped: the Chrome extension, UI screens, text extraction, word index, model gateway and Ask are all in the tree and merged on `main`. The versions in the body are that run's — Vitest `4.0.15` in the setup section below — not current ones; the closing note about PRs #55–#59 is a later addition and carries that run's Vitest `5.1.2`. For the current build and test state, see [`build-and-test-summary.md`](build-and-test-summary.md).

**Scope:** The U-01 library slice on this laptop. The Chrome extension, screens, text extraction, word index, model gateway, and Ask are not in the tree.

The library source is local. Remote `construction/01-functional-design` at `5fda531` does not contain `src/library/`. These commands apply to the working tree that contains that source.

## Prerequisites

- **Build tool:** Node.js 22.23.3 and npm 10.9.9. This run used those versions.
- **Dependencies:** `npm install` reads `package.json`. The test tools are Vitest 4.0.15 and fast-check 4.5.3. TypeScript is a dev dependency.
- **Environment variables:** None are required. `FAST_CHECK_SEED` may be set to repeat the property tests. This run used the default seed `20261205`.
- **System:** One laptop. The library uses Node's built-in SQLite. No cloud account and no model install are required for this slice.

## Build steps

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

No configuration file is required. Do not put a key in the repository.

### 3. Check the library

```bash
npm run typecheck
npm test
```

There was no separate compile step in the initial Dec 5 slice (`npm start` ran `src/library/main.ts` directly). On the integrated build (`package.json`), `npm start` runs `npm run build:ui` first and then starts `src/library/main.ts`.

### 4. Verify

- **Expected output:** `tsc --noEmit` prints nothing and exits 0. `npm test` reports 21 passed and 2 todo.
- **Artifacts:** `data/library.sqlite` and `data/originals/` appear when the library or a test stores a file. `data/` is gitignored.
- **Acceptable warning:** Node prints `ExperimentalWarning: SQLite is an experimental feature`. That warning is expected on Node 22.

## Troubleshooting

### Port 4310 is already in use

- **Cause:** Another program is bound to `127.0.0.1:4310`.
- **What happens:** `npm start` prints `Port 4310 is already in use. The library did not start.` and exits.

### `src/library` is missing

- **Cause:** The command was run from the pushed branch before the library commit exists.
- **What to do:** Use the working tree that contains `src/library/`, or wait until that commit is pushed.

## Deadline read, 2026-12-12

Same commands, on `lawrence/deadlines`. `npm run typecheck` exited 0. `npm test` exited 0: 690 passed, 2 todo. Node 22.23.3, npm 10.9.9. The SQLite experimental warning is still expected. `GET /deadlines` is served by `npm start` on `127.0.0.1:4310`. No new environment variable.

## Ask buddy (Mochi), 2026-12-13

Same commands, on `iris/ask-buddy` at `383d93d` (PR 47, stacked on PR 32). `npm run typecheck` exited 0. `npm run build:ui` wrote `dist/ui`; `npm run build:extension` exited 0. Node 22.22.3, npm 10.9.8: the team's 22.23.3 is not installed on this laptop. Mochi is inline SVG and CSS in the library page: no new dependency, asset, environment variable or route.

## Integrated Construction Candidate, 2026-12-14

On `construction/01-functional-design` (`92d2cd8`) with Node `v22.23.3` / npm `10.9.9`: `npm run typecheck`, `npm test`, `npm run build:ui`, and `npm run build:extension` all exited `0`, producing `dist/ui` and `dist/extension`. `npm start` serves the built UI and library API on `http://127.0.0.1:4310`, and `npm run mcp` serves the 9-tool read-only MCP stdio server against it.

## Post-Integration `main` (`d1ed000`), 2026-12-14

After PRs #55–#59 merged into `main` (Vitest `5.1.2`), `npm run typecheck`, `npm test` (`79` files, `874` passed, `0` failed, `0` todo), `npm run build:ui`, and `npm run build:extension` all exit `0` with Node `v22.23.3` and npm `10.9.9`.
