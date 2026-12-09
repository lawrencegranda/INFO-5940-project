import { performance } from "node:perf_hooks";
import type { SemanticScore } from "../src/library/domain.ts";
import { INPUT_PREFIX, SEMANTIC_DEFAULTS, createOllamaSemanticScorer } from "../src/library/gateways/semantic-score.ts";

// Synthetic evidence only. This calls the application scorer, not a direct embed probe.
const model = process.env.OLLAMA_EMBED_MODEL ?? SEMANTIC_DEFAULTS.model;
const scorer = createOllamaSemanticScorer({ model });
const deadline = "INFO 5940: The final course project report is due December 16, 2026.";
const paraphrase = "For INFO 5940, submit your final project report by December 16, 2026.";
const unrelated = "The campus cafe serves avocado toast and iced coffee for breakfast.";

try {
  const response = await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("No model metadata");
  const tags = await response.json() as { models?: { name: string; digest: string }[] };
  const installed = tags.models?.find((candidate) => candidate.name === model);
  console.log(JSON.stringify({ check: "configuration", model, digest: installed?.digest ?? null,
    expectedDimensions: SEMANTIC_DEFAULTS.dimensions, inputPrefix: INPUT_PREFIX, scale: [-1, 1], truncate: false }));
} catch {
  console.error("Local Ollama model metadata could not be read.");
  process.exitCode = 1;
}

const observations = new Map<string, SemanticScore>();
for (const [name, left, right] of [
  ["identical", deadline, deadline],
  ["paraphrase", deadline, paraphrase],
  ["unrelated", deadline, unrelated],
  ["reversed", paraphrase, deadline],
] as const) {
  const started = performance.now();
  const result = await scorer.score(left, right);
  observations.set(name, result);
  console.log(JSON.stringify({ check: name, result, elapsedMs: Math.round(performance.now() - started) }));
  if (result.kind !== "score" || !Number.isFinite(result.value) || result.value < -1 || result.value > 1) {
    process.exitCode = 1;
  }
}
const self = observations.get("identical")!;
const similar = observations.get("paraphrase")!;
const other = observations.get("unrelated")!;
const reversed = observations.get("reversed")!;
if (self.kind === "score" && Math.abs(self.value - 1) > 1e-6) process.exitCode = 1;
if (similar.kind === "score" && other.kind === "score" && similar.value <= other.value) process.exitCode = 1;
if (similar.kind === "score" && reversed.kind === "score" && Math.abs(similar.value - reversed.value) > 1e-6) {
  process.exitCode = 1;
}

const missing = await createOllamaSemanticScorer({ model: "course-copilot-smoke-missing:never-installed" })
  .score(deadline, paraphrase);
console.log(JSON.stringify({ check: "missing_model", result: missing }));
if (missing.kind !== "missing") process.exitCode = 1;

// Fits the application's byte cap but exceeds this candidate model's context.
// A refused input is safe; a numeric score over silently shortened text is not.
const oversized = "This is a synthetic paragraph about a course deadline. ".repeat(4000);
const context = await scorer.score(oversized, paraphrase);
console.log(JSON.stringify({ check: "over_context", result: context }));
if (context.kind === "score") process.exitCode = 1;

console.log("These synthetic observations do not calibrate X/Y or activate merging or hybrid retrieval.");
