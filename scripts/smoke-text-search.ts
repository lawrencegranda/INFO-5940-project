// Step 11 check: search your own PDF and HTML files through the real
// extractor. Files are copied into a temporary library that is deleted
// afterwards. No model or network is used. It prints what happened, including
// files that could not be read; it does not decide pass or fail. The output
// has file names and short previews, so do not share it for private files.
//
// node --experimental-strip-types scripts/smoke-text-search.ts <file...> -- "<query>" ["<query>"...]

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { performance } from "node:perf_hooks";
import { textExtractor } from "../src/library/extraction/extractor.ts";
import { createJobRunner } from "../src/library/jobs.ts";
import { fetchPassages, searchCourse } from "../src/library/query/word-search.ts";
import { openStore } from "../src/library/store.ts";

const REPEATS = 20;
const args = process.argv.slice(2);
const split = args.indexOf("--");
const files = split < 0 ? args : args.slice(0, split);
const queries = split < 0 ? [] : args.slice(split + 1);
if (files.length === 0 || queries.length === 0) {
  console.error('Usage: smoke-text-search.ts <file...> -- "<query>" ["<query>"...]');
  process.exit(1);
}

const ms = (value: number) => Math.round(value * 100) / 100;
const course = { id: "smoke", title: "Smoke" };
const dir = mkdtempSync(join(tmpdir(), "course-copilot-text-search-"));
const store = openStore(dir);
try {
  const jobs = createJobRunner(store, textExtractor);
  const names = new Map<string, string>();
  for (const [index, file] of files.entries()) {
    const name = basename(file);
    const saved = store.save({
      place: { kind: "web", address: `https://smoke.example.edu/${index}` },
      bytes: readFileSync(file),
      course,
      failureReason: null,
      day: new Date().toISOString().slice(0, 10),
    });
    if (!saved.stored || !saved.jobId) {
      console.log(JSON.stringify({ file: name, status: "not stored" }));
      continue;
    }
    names.set(saved.documentId, name);
    const started = performance.now();
    await jobs.schedule(saved.jobId);
    const readMs = ms(performance.now() - started);
    const job = store.getJob(saved.jobId);
    console.log(JSON.stringify({
      file: name,
      status: job?.status,
      message: job?.message,
      passages: store.selectedRead(saved.documentId)?.passages.length ?? 0,
      readAndIndexMs: readMs,
    }));
  }
  for (const query of queries) {
    const times: number[] = [];
    let result = searchCourse(store, { courseId: course.id, query });
    for (let run = 0; run < REPEATS; run += 1) {
      const started = performance.now();
      result = searchCourse(store, { courseId: course.id, query });
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const fetched = fetchPassages(store, { courseId: course.id, refs: result.items.map((item) => item.ref) });
    console.log(JSON.stringify({
      query,
      status: result.status,
      medianMs: ms(times[REPEATS / 2] ?? 0),
      slowestMs: ms(times[REPEATS - 1] ?? 0),
      fetched: fetched.items.length,
      hits: result.items.map((item) => ({
        file: names.get(item.ref.documentId),
        location: item.location,
        preview: item.preview.replace(/\s+/g, " ").slice(0, 100),
      })),
    }, null, 2));
  }
} finally {
  store.close();
  rmSync(dir, { recursive: true, force: true });
}
