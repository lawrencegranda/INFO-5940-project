import { resolve } from "node:path";
import { createCourseGate } from "./course-gate.ts";
import { textExtractor } from "./extraction/extractor.ts";
import { createJobRunner } from "./jobs.ts";
import { createOllamaGateway, resolvePreferredOllamaModel, warmUpOllamaModel } from "./gateways/ollama.ts";
import { trackFactsBuild } from "./knowledge/facts-build-flight.ts";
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
// Step 12: the local model (Xiaolong's gateway). When Ollama is off or the
// model is missing, the gateway answers `unavailable` and only rule facts are kept.
const model = await resolvePreferredOllamaModel({ envModel: process.env.OLLAMA_MODEL });
const gateway = createOllamaGateway({ model });
// Load the model now, in the background. A cold load takes longer than a single
// request may, so the first page saved after a restart would otherwise fail.
void warmUpOllamaModel({ model }).then((ready) => {
  if (ready) console.log(`Local model ${model} is loaded.`);
});
// Step 9b: course facts after each successful read of a filed document.
const jobs = createJobRunner(
  store,
  textExtractor,
  async (documentId, versionId) => {
    await trackFactsBuild(store, gateway, documentId, versionId);
  },
);

try {
  const server = await startLibraryServer(
    { store, gate, jobs, gateway },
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
