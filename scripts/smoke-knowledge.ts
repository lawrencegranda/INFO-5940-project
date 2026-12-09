// Step 12 smoke test: course facts, conflicts, summaries, and filing
// suggestions with the real local model. Synthetic course text only, in a
// temporary library that is deleted afterwards. It prints what the model
// returned, including wrong answers; it does not decide pass or fail.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { UNMEASURED_THRESHOLDS } from "../src/library/domain.ts";
import { textExtractor } from "../src/library/extraction/extractor.ts";
import { createOllamaGateway } from "../src/library/gateways/ollama.ts";
import { createJobRunner, semanticScoreMissing } from "../src/library/jobs.ts";
import { buildFacts, type FactsBuild } from "../src/library/knowledge/build.ts";
import { readConflicts } from "../src/library/knowledge/conflicts.ts";
import { suggestFiling } from "../src/library/knowledge/filing.ts";
import { draftSummary } from "../src/library/knowledge/summaries.ts";
import { openStore } from "../src/library/store.ts";

const model = process.env.OLLAMA_MODEL ?? "gemma3:4b";
const gateway = createOllamaGateway({ model });
const day = new Date().toISOString().slice(0, 10);
const info = { id: "info-5940", title: "INFO 5940 Applied Machine Learning" };
const cs = { id: "cs-5110", title: "CS 5110 Algorithms" };

const syllabus = [
  "INFO 5940 Syllabus, Fall 2026",
  "",
  "Lectures meet Tuesdays and Thursdays at 2:55 pm in Gates G01.",
  "",
  "Assignment 2 is due November 20, 2026.",
  "",
  "The midterm exam is on October 15, 2026 in Statler Hall 185.",
  "",
  "The final project is a group project. Reports are due December 16, 2026.",
  "",
].join("\n");
const announcement = [
  "INFO 5940 Announcement",
  "",
  "Assignment 2 has moved from November 20 to November 22, 2026.",
  "",
].join("\n");

function print(check: string, started: number, result: unknown) {
  console.log(JSON.stringify({ check, elapsedMs: Math.round(performance.now() - started), result }, null, 2));
}

const dir = mkdtempSync(join(tmpdir(), "course-copilot-smoke-"));
const store = openStore(dir);
try {
  const builds: Array<{ name: string; started: number; result: FactsBuild }> = [];
  let current = "";
  const runner = createJobRunner(
    store,
    textExtractor,
    semanticScoreMissing,
    UNMEASURED_THRESHOLDS,
    async (documentId, versionId) => {
      const started = performance.now();
      builds.push({ name: current, started, result: await buildFacts(store, gateway, documentId, versionId) });
    },
  );

  async function saveAndRead(name: string, text: string, course: typeof info | null) {
    const saved = store.save({
      place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
      bytes: Buffer.from(text),
      course,
      failureReason: null,
      day,
    });
    if (!saved.stored || !saved.jobId) throw new Error(`${name} was not stored`);
    current = name;
    await runner.schedule(saved.jobId);
    return saved;
  }

  console.log(`Model: ${model}`);
  store.save({
    place: { kind: "web", address: "https://canvas.example.edu/files/cs-notes.txt" },
    bytes: Buffer.from("CS 5110 lecture notes on dynamic programming.\n"),
    course: cs,
    failureReason: null,
    day,
  });
  const first = await saveAndRead("syllabus.txt", syllabus, info);
  await saveAndRead("announcement.txt", announcement, info);
  for (const build of builds) print(`facts: ${build.name}`, build.started, build.result);
  console.log(JSON.stringify({ check: "stored facts", result: store.listFacts(info.id).map((fact) => ({
    subject: fact.subject, value: fact.value, replaces: fact.replaces, origin: fact.origin, quote: fact.quote,
  })) }, null, 2));

  let started = performance.now();
  const conflicts = readConflicts(store, info.id);
  print("conflicts", started, conflicts.found ? {
    notBuilt: conflicts.value.notBuilt.length,
    results: conflicts.value.results.map((result) => result.kind === "conflict"
      ? { kind: result.kind, subject: result.subject, values: result.claims.map((claim) => claim.value) }
      : { kind: result.kind, subject: result.subject, value: result.claim.value }),
  } : conflicts);

  started = performance.now();
  print("summary: syllabus", started, await draftSummary(
    { courseId: info.id, passages: store.listCitablePassages(first.versionId) },
    gateway,
  ));

  const unfiled = await saveAndRead("unfiled-syllabus.txt", syllabus.replace("Fall 2026", "Fall 2026 (copy)"), null);
  started = performance.now();
  print("filing: unfiled syllabus", started, await suggestFiling(
    { itemId: unfiled.documentId, passages: store.listCitablePassages(unfiled.versionId), courses: store.listCourses() },
    gateway,
  ));
} finally {
  store.close();
  rmSync(dir, { recursive: true, force: true });
}
