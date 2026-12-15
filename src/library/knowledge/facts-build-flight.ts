// Tracks course-facts builds so the course page can poll without treating
// every not-yet-built file as still running. The set stays here, not inside
// buildFacts, so tests of the save itself do not share UI state.

import type { ModelGateway } from "../gateways/contracts.ts";
import type { LibraryStore } from "../store.ts";
import { buildFacts, type FactsBuild } from "./build.ts";

const inFlight = new Set<string>();

function key(documentId: string, courseId: string): string {
  return `${documentId}\u0000${courseId}`;
}

export function beginFactsBuild(documentId: string, courseId: string): boolean {
  const slot = key(documentId, courseId);
  if (inFlight.has(slot)) return false;
  inFlight.add(slot);
  return true;
}

export function endFactsBuild(documentId: string, courseId: string): void {
  inFlight.delete(key(documentId, courseId));
}

export function listFactsBuildInFlight(courseId: string): string[] {
  const prefix = `\u0000${courseId}`;
  return [...inFlight]
    .filter((slot) => slot.endsWith(prefix))
    .map((slot) => slot.slice(0, slot.length - prefix.length));
}

export async function trackFactsBuild(
  store: LibraryStore,
  gateway: ModelGateway,
  documentId: string,
  versionId: string,
): Promise<FactsBuild | { status: "skipped" }> {
  let courseId = "";
  let started = false;
  try {
    const document = store.getDocument(documentId);
    if (!document?.courseId || !versionId) return { status: "skipped" };
    courseId = document.courseId;
    started = beginFactsBuild(documentId, courseId);
    if (!started) return { status: "skipped" };
    const built = await buildFacts(store, gateway, documentId, versionId);
    if (built.status === "refused") {
      console.error(`Course facts were not saved: ${built.reason}`);
    } else if ((built.status === "saved" || built.status === "empty") && built.error) {
      console.error(built.error);
    }
    return built;
  } catch (error) {
    console.error("Building course facts failed:", error);
    return { status: "skipped" };
  } finally {
    if (started) endFactsBuild(documentId, courseId);
  }
}