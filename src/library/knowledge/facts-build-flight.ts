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
  allowFollowUp = true,
): Promise<FactsBuild | { status: "skipped" }> {
  let courseId = "";
  let started = false;
  let usedRead: string | null = null;
  let built: FactsBuild | { status: "skipped" } = { status: "skipped" };
  try {
    const document = store.getDocument(documentId);
    if (!document?.courseId || !versionId) return { status: "skipped" };
    const read = store.listCitablePassagesWithRead(versionId);
    if (!read.textReadId) return { status: "skipped" };
    usedRead = read.textReadId;
    courseId = document.courseId;
    started = beginFactsBuild(documentId, courseId);
    if (!started) return { status: "skipped" };
    built = await buildFacts(store, gateway, documentId, versionId);
    if (built.status === "refused") {
      console.error(`Course facts were not saved: ${built.reason}`);
    } else if ((built.status === "saved" || built.status === "empty") && built.error) {
      console.error(built.error);
    }
  } catch (error) {
    console.error("Building course facts failed:", error);
    built = { status: "skipped" };
  } finally {
    if (started) endFactsBuild(documentId, courseId);
  }
  if (allowFollowUp && started && usedRead) {
    const current = store.getDocument(documentId);
    const currentVersion = current?.currentVersionId;
    if (currentVersion && currentVersion !== versionId) {
      const currentRead = store.listCitablePassagesWithRead(currentVersion);
      if (currentRead.textReadId) {
        return trackFactsBuild(store, gateway, documentId, currentVersion, false);
      }
    }
    const latest = store.listCitablePassagesWithRead(versionId).textReadId;
    if (latest && latest !== usedRead) {
      return trackFactsBuild(store, gateway, documentId, versionId, false);
    }
  }
  return built;
}