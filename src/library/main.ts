import { resolve } from "node:path";
import { createCourseGate } from "./course-gate.ts";
import { textExtractor } from "./extraction/extractor.ts";
import { UNMEASURED_THRESHOLDS } from "./domain.ts";
import { createJobRunner, semanticScoreMissing } from "./jobs.ts";
import { buildFacts, modelNotConnected } from "./knowledge/build.ts";
import {
  LIBRARY_HOST,
  LIBRARY_PORT,
  portTakenMessage,
  startLibraryServer,
} from "./server.ts";
import { openStore } from "./store.ts";

const dataDir = resolve(process.cwd(), "data");
const store = openStore(dataDir);
const gate = createCourseGate(store);
// Step 9b: course facts after each successful read of a filed document.
// Rule facts only until Step 12 connects the real gateway.
const jobs = createJobRunner(
  store,
  textExtractor,
  semanticScoreMissing,
  UNMEASURED_THRESHOLDS,
  async (documentId, versionId) => {
    const built = await buildFacts(store, modelNotConnected, documentId, versionId);
    if (built.status === "refused") {
      console.error(`Course facts were not saved: ${built.reason}`);
    } else if (built.status === "saved" && built.error) {
      console.error(built.error);
    }
  },
);

try {
  const server = await startLibraryServer(
    { store, gate, jobs },
    LIBRARY_PORT,
    LIBRARY_HOST,
  );
  console.log(
    `Course Copilot library listening on http://${LIBRARY_HOST}:${server.port}`,
  );
  console.log(
    `Saved courses are in ${dataDir}. Deleting that folder resets the library.`,
  );
} catch (error) {
  if (
    error instanceof Error &&
    error.message === portTakenMessage(LIBRARY_PORT)
  ) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
