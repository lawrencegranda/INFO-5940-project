# U-01 Tech Stack Decisions

**Stage:** Construction / NFR Requirements
**Unit:** U-01 Local Course Copilot
**Status:** Approved on 2026-12-04. Versions in `package.json` are the installed test tools. The embedding model is intentionally not selected.

## Decisions

| Area                | Choice                                                 | Why                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Library language    | TypeScript                                             | The approved local library is TypeScript.                                                                                                                                                  |
| Library runtime     | Node.js                                                | The library and the read-only tool entry run as local Node processes.                                                                                                                      |
| Capture             | Chrome Manifest V3 extension                           | The student saves the page they are viewing. The extension returns when the file is stored.                                                                                                |
| Storage             | SQLite with FTS5, plus the original files on disk      | NFR-01. Word search can run without a model. Original bytes stay readable.                                                                                                                 |
| Example tests       | Vitest                                                 | NFR-06.                                                                                                                                                                                    |
| Property tests      | fast-check                                             | NFR-06 selects property tests for pure transforms, round trips, and version rules. fast-check runs inside Vitest and provides custom generators, shrinking, and a seed for a failing case. |
| Generative model    | Local Ollama, first candidate `gemma3:4b`              | NFR-07. It is a candidate until a laptop smoke test measures it. It is not required to save a file or search by words.                                                                     |
| Semantic similarity | A local embedding model, selected by later measurement | The approved merge rule needs a semantic score. No model is named here. When the score is missing, the library flags the pair instead of merging it.                                       |
| Hosting             | None                                                   | One laptop. No cloud service.                                                                                                                                                              |

## Property-test dependency

`fast-check` and `vitest` are dev dependencies in the repository `package.json`. Application source is not part of this stage. The test files that use these tools are written in code generation.

fast-check is the property framework for the TypeScript library. It supports custom generators, automatic shrinking, and seed-based reruns. Vitest remains the runner for both example tests and property tests.

## Deferred measurements

These stay open until a laptop run, and they do not block the stack above:

- The literal overlap threshold X and the semantic threshold Y.
- Which local embedding model produces the semantic score.
- Whether `gemma3:4b` is the generation model that stays.
- Observed time and memory for a save, a text read, and a word search.
