// Step 9a. Conflicts read for one course, for the MCP's get_conflicts tool and
// the screens. Read-only: it never calls a model and never writes (rules 25-27,
// 30; US-15, US-18). The route is GET /courses/:courseId/conflicts.

import type { CourseRead } from "../course-gate.ts";
import type { LibraryStore, StoredFact } from "../store.ts";
import { listFactsBuildInFlight } from "./facts-build-flight.ts";
import { precedenceView, type PrecedenceResult } from "./precedence.ts";

export type CourseConflicts = {
  courseId: string;
  // Every subject with stored facts: the claim that applies, or the claims
  // that stay an open conflict. Each claim keeps its quote and origin.
  results: PrecedenceResult<StoredFact>[];
  // Documents whose current version was read but whose facts are not built.
  // An empty results list with documents here means "not checked yet", not
  // "no conflicts". A missing summary does not put a document here.
  notBuilt: Array<{ documentId: string; versionId: string }>;
  // Documents whose facts build started after filing and has not finished.
  factsBuilding: string[];
};

export function readConflicts(
  store: LibraryStore,
  courseId: string,
): CourseRead<CourseConflicts> {
  if (!store.listCourses().some((course) => course.id === courseId)) {
    return { found: false };
  }
  return {
    found: true,
    value: {
      courseId,
      results: precedenceView(courseId, store.listFacts(courseId)),
      notBuilt: store
        .listKnowledgeToRebuild(courseId)
        .filter((rebuild) => rebuild.facts)
        .map(({ documentId, versionId }) => ({ documentId, versionId })),
      factsBuilding: listFactsBuildInFlight(courseId),
    },
  };
}
