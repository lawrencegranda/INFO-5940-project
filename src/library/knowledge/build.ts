// Step 9b. Course facts after a successful read (Decision 8; rules 8, 24, 25,
// 30). Builds and saves the facts of one filed document version. It opens no
// database itself: it uses the store it is given.

import type { ModelGateway } from "../gateways/contracts.ts";
import type { LibraryStore } from "../store.ts";
import { draftFacts, type RejectedFact } from "./claims.ts";

export type FactsBuild =
  // Unfiled documents get no course facts, and the gateway is not called.
  | { status: "unfiled" }
  // The store refused the save, for example because a newer version is current.
  | { status: "refused"; reason: string }
  | {
      status: "saved";
      facts: number;
      rejected: RejectedFact[];
      // The model's fact error, if any. Facts found without the model are kept.
      error: string | null;
      model: string | null;
    };

// Used until Step 12 connects the real gateway: only rule facts are saved.
export const modelNotConnected: ModelGateway = {
  async generate() {
    return { status: "unavailable", reason: "The local model is not connected yet." };
  },
};

export async function buildFacts(
  store: LibraryStore,
  gateway: ModelGateway,
  documentId: string,
  versionId: string,
  day: string = new Date().toISOString().slice(0, 10),
): Promise<FactsBuild> {
  const document = store.getDocument(documentId);
  if (!document?.courseId) {
    return { status: "unfiled" };
  }
  const version = store.listVersions(documentId).find((each) => each.id === versionId);
  const { textReadId, passages } = store.listCitablePassagesWithRead(versionId);
  const result = await draftFacts(
    {
      courseId: document.courseId,
      passages,
      // Decision 7: nothing saved yet says a file came from the instructor.
      role: "unknown",
      // A date without a year takes the year the file was first captured.
      capturedAt: version?.firstSaved ?? day,
    },
    gateway,
  );
  const saved = store.saveFacts(documentId, versionId, result.facts, day, textReadId);
  if (!saved.saved) {
    return { status: "refused", reason: saved.reason };
  }
  return {
    status: "saved",
    facts: result.facts.length,
    rejected: result.rejected,
    error: result.error,
    model: result.model,
  };
}
