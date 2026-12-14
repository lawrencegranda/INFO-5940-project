# U-01 NFR Requirements Plan

**Stage:** Construction / NFR Requirements
**Unit:** U-01 Local Course Copilot
**Status:** Assessment written from the approved functional design and NFR-01 through NFR-07. No new product question was open.
**Branch:** `construction/01-functional-design`

## Category assessment

| Category        | Resolution                                                                                                                                                                                     | New question                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Scalability     | One student and one laptop. No growth tier or extra instances.                                                                                                                                 | None. NFR-01 already fixes this.                                                      |
| Performance     | The extension returns after the file is stored. Text extraction and similarity run in the background. No millisecond target is set before measurement.                                         | None. NFR-07 and the approved save flow already fix this.                             |
| Availability    | The saved library remains usable after a restart and while local AI is unavailable. There is no second site or failover cluster.                                                               | None. NFR-01 and NFR-05 already fix this.                                             |
| Security        | No LMS tokens are stored. Capture is explicit. Course reads stay inside the filed course. Source text is untrusted.                                                                            | None. NFR-02 already fixes this. The security baseline extension is disabled.         |
| Reliability     | A transfer or library job tries twice, then the student is told in the place already chosen. A missing semantic score flags a possible match instead of merging it.                            | None. The approved functional design fixes this.                                      |
| Maintainability | Vitest covers example scenarios. fast-check covers the properties named in the functional design.                                                                                              | None. NFR-06 names Vitest and selected property tests. TypeScript selects fast-check. |
| Usability       | The extension stays fast. The library shows extraction and search problems, the unfiled inbox, and a manual match flag.                                                                        | None. The approved screens fix this.                                                  |
| Tech stack      | TypeScript, Node, Chrome MV3, SQLite with FTS5, local files, Vitest, and fast-check. The embedding model used for semantic similarity is measured later. Until it runs, the flag path applies. | None. Inception already separated the embedding choice from this requirement.         |

## Checklist

- [x] Read the approved U-01 functional design.
- [x] Compare each NFR category with NFR-01 through NFR-07.
- [x] Select fast-check for the partial property tests and record it in the tech stack.
- [x] Write `nfr-requirements.md` and `tech-stack-decisions.md`.
- [x] Present the assessment for approval before NFR Design.
