import { performance } from "node:perf_hooks";
import { createOllamaGateway } from "../src/library/gateways/ollama.ts";
import type { GatewayRequest } from "../src/library/gateways/contracts.ts";

// Synthetic evidence only. This exercises the application adapter, not a direct API probe.
const gateway = createOllamaGateway({ model: process.env.OLLAMA_MODEL ?? "gemma3:4b" });
const request: GatewayRequest = {
  scope: { kind: "course", courseId: "smoke-course" },
  prompt: "Extract the project deadline as an ISO date and cite its passageId.",
  passages: [{
    passageId: "smoke-passage-1",
    text: "The INFO 5940 project report is due December 16, 2026.",
    location: { kind: "page", page: 1 },
  }],
  schema: {
    type: "object",
    properties: {
      date: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
      passageId: { type: "string", enum: ["smoke-passage-1"] },
    },
    required: ["date", "passageId"],
    additionalProperties: false,
  },
};

const started = performance.now();
const course = await gateway.generate<{ date: string; passageId: string }>(request);
const courseMs = Math.round(performance.now() - started);
if (course.status !== "ok" || course.data.date !== "2026-12-16") {
  console.error(JSON.stringify({ check: "course", result: course, elapsedMs: courseMs }));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ check: "course", result: course, elapsedMs: courseMs }));
  const unfiledStarted = performance.now();
  const unfiled = await gateway.generate<{ courseId: string }>({
    scope: { kind: "unfiled", itemId: "smoke-item" },
    prompt: "Suggest the matching course from the existing candidates: INFO 5940 (id smoke-course).",
    passages: request.passages,
    schema: {
      type: "object",
      properties: { courseId: { type: "string", enum: ["smoke-course"] } },
      required: ["courseId"], additionalProperties: false,
    },
  });
  console.log(JSON.stringify({ check: "unfiled", result: unfiled, elapsedMs: Math.round(performance.now() - unfiledStarted) }));
  if (unfiled.status !== "ok") process.exitCode = 1;

  const missing = await createOllamaGateway({ model: "course-copilot-smoke-missing:never-installed" }).generate(request);
  console.log(JSON.stringify({ check: "missing_model", result: missing }));
  if (missing.status !== "unavailable") process.exitCode = 1;
}
