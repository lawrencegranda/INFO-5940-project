// A real library for the Ask screen tests (tests/ui/ask.example.test.tsx).
//
// The screen tests run in happy-dom, which cannot load the library's
// `node:sqlite`, so each test starts this script in its own Node process:
// a temporary store with the files of one scenario, Lawrence's Ask route and
// Xiaolong's fake gateway, on a free port. It prints one JSON line with the
// port and the saved ids, and stops when its stdin closes. In the `held`
// scenario the model answers only after the test writes "release" to stdin.
//
// Run: node --experimental-strip-types tests/ui/ask-library.ts <scenario>
import { createInterface } from "node:readline";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course, PassageLocation } from "../../src/library/domain.ts";
import type { GatewayRequest, GatewayResult, ModelGateway } from "../../src/library/gateways/contracts.ts";
import { fakeGateway } from "../../src/library/gateways/fake.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "../library/helpers.ts";

export const INFO: Course = { id: "info-5940", title: "INFO 5940 Applied Generative AI" };
export const HIST: Course = { id: "hist-2000", title: "HIST 2000 Modern Europe" };

export const SCENARIOS = [
  "cited",
  "differ",
  "retrieval-only",
  "no-evidence",
  "search-unavailable",
  "error",
  "held",
  "scope",
  "many-courses",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export type Saved = { documentId: string; passageId: string };
export type Started = { port: number; files: Record<string, Saved> };

const idle: TextExtractor = {
  async read() {
    return { status: "failed", text: "", reason: "not used" };
  },
};

let count = 0;

function promptLine(prompt: string, prefix: string): string {
  return prompt.split("\n").find((row) => row.startsWith(prefix))?.slice(prefix.length) ?? "";
}

function sawTool(prompt: string): boolean {
  return prompt.includes("Tool results:\n");
}

// The screen calls the harness. The first model step searches the question in
// the first selected course. The next step is the scripted answer.
function harnessSearch(prompt: string) {
  const courseId = promptLine(prompt, "Selected courses: ").split(", ").filter(Boolean)[0] ?? INFO.id;
  return { action: "search", courseId, query: promptLine(prompt, "Question: ") };
}

function searchThen(answer: Record<string, unknown>) {
  return fakeGateway.ok((req) => (sawTool(req.prompt) ? answer : harnessSearch(req.prompt)));
}

// A file saved in a course with one read passage, as the route tests do.
function addFile(
  store: LibraryStore,
  course: Course,
  name: string,
  text: string,
  location: PassageLocation = { kind: "page", page: 1 },
): Saved {
  count += 1;
  const saved = store.save({
    place: { kind: "local", importIdentity: `ask-test-${count}`, displayName: name },
    bytes: Buffer.from(`${count}:${text}`),
    course,
    failureReason: null,
    day: "2026-12-02",
  });
  if (!saved.stored) throw new Error("Expected the file to be stored.");
  store.recordExtraction(
    saved.versionId,
    { status: "success", text, passages: [{ text, location }], reason: null },
    "2026-12-02",
  );
  const read = store.selectedRead(saved.documentId);
  if (!read) throw new Error("Expected a selected read.");
  return { documentId: saved.documentId, passageId: read.passages[0]?.passageId ?? "" };
}

function deadline(store: LibraryStore, file: Saved, value: string, subject = "assignment-2:deadline"): void {
  const read = store.selectedRead(file.documentId);
  if (!read) throw new Error("Expected a selected read.");
  store.saveFacts(
    file.documentId,
    read.versionId,
    [{ subject, value, role: "unknown", passage: 0, capturedAt: "2026-12-02", origin: "rule" }],
    "2026-12-02",
  );
}

async function main(scenario: Scenario): Promise<void> {
  const { store, cleanup } = tempStore();
  const files: Record<string, Saved> = {};
  let served: LibraryStore = store;
  let gateway: ModelGateway;
  let release: () => void = () => {};

  switch (scenario) {
    case "cited":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "Assignment 2 is due November 20.", { kind: "page", page: 3 });
      files.ed = addFile(store, INFO, "Ed post A2 update.html", "Assignment 2 is now due November 22.", {
        kind: "range",
        start: 0,
        end: 37,
      });
      gateway = searchThen({
        action: "answer",
        text: "The Ed post moves Assignment 2 to November 22. The syllabus says November 20.",
        passageIds: [files.ed.passageId, files.syllabus.passageId],
        notes: [],
      });
      break;
    case "differ":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "Assignment 2 is due 2026-12-16.");
      files.ed = addFile(store, INFO, "Ed post.html", "Assignment 2 is now due 2026-12-18.");
      deadline(store, files.syllabus, "2026-12-16");
      deadline(store, files.ed, "2026-12-18");
      // A second item, later, so the example questions have two to rotate.
      files.quiz = addFile(store, INFO, "Quiz 5 moved.html", "Quiz 5 moved to 2026-12-20.");
      deadline(store, files.quiz, "2026-12-20", "quiz-5:exam-date");
      gateway = searchThen({
        action: "answer",
        text: "The saved files conflict: the syllabus says December 16, while the Ed post says December 18.",
        passageIds: [files.syllabus.passageId, files.ed.passageId],
        notes: [],
      });
      break;
    case "retrieval-only":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "The final exam is in Barton Hall.", { kind: "page", page: 2 });
      gateway = fakeGateway.from((req) =>
        sawTool(req.prompt)
          ? { status: "unavailable", reason: "fake: the model is not connected" }
          : { status: "ok", data: harnessSearch(req.prompt), model: "fake-model" },
      );
      break;
    case "no-evidence":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "The draft is due Monday.");
      gateway = searchThen({ action: "answer", text: "", passageIds: [], notes: [] });
      break;
    case "search-unavailable":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "The draft is due Monday.");
      served = { ...store, matchWordIndex: () => ({ status: "unavailable", reason: "no FTS5" }) };
      gateway = searchThen({
        action: "answer",
        text: "",
        passageIds: [],
        notes: ["Search can't be read right now."],
      });
      break;
    case "error":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "The draft is due Monday.");
      gateway = fakeGateway.invalidOutput("fake: the model wrote no JSON");
      break;
    case "held": {
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "The final exam is in Barton Hall 200.");
      files.essay = addFile(store, HIST, "Essay prompt.pdf", "The essay is due January 8.");
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      gateway = {
        async generate<T>(req: GatewayRequest): Promise<GatewayResult<T>> {
          if (!sawTool(req.prompt)) {
            await held;
            return { status: "ok", data: harnessSearch(req.prompt), model: "fake-model" } as GatewayResult<T>;
          }
          return {
            status: "ok",
            data: {
              action: "answer",
              text: "Barton Hall 200.",
              passageIds: [files.syllabus.passageId],
              notes: [],
            },
            model: "fake-model",
          } as GatewayResult<T>;
        },
      };
      break;
    }
    case "many-courses":
    case "scope":
      files.syllabus = addFile(store, INFO, "Syllabus.pdf", "Assignment 2 is due November 20.");
      files.essay = addFile(store, HIST, "Essay prompt.pdf", "The essay is due January 8.");
      addFile(store, { id: "bio-230", title: "BIO 230 Biology" }, "Biology.pdf", "Read chapter 3.");
      if (scenario === "many-courses") {
        for (const course of [
          { id: "arch-210", title: "ARCH 210 Architecture" },
          { id: "cs-3110", title: "CS 3110 Programming" },
          { id: "econ-3020", title: "ECON 3020 Economics" },
          { id: "math-2940", title: "MATH 2940 Linear Algebra" },
          { id: "writ-1380", title: "WRIT 1380 Writing" },
        ]) addFile(store, course, "Notes.pdf", "Read the notes.");
      }
      gateway = fakeGateway.ok((req) => ({
        action: "answer",
        text: "",
        passageIds: [],
        notes: [promptLine(req.prompt, "Selected courses: "), "Start with the draft."],
      }));
      break;
  }

  const server = await startLibraryServer(
    { store: served, gate: createCourseGate(served), jobs: createJobRunner(served, idle), gateway },
    0,
  );
  process.stdout.write(`${JSON.stringify({ port: server.port, files } satisfies Started)}\n`);

  const input = createInterface({ input: process.stdin });
  input.on("line", (line) => {
    if (line.trim() === "release") release();
  });
  input.on("close", () => {
    release();
    void server.close().finally(() => {
      cleanup();
      process.exit(0);
    });
  });
}

const scenario = process.argv[2] as Scenario | undefined;
if (scenario && (SCENARIOS as readonly string[]).includes(scenario)) {
  void main(scenario);
}
