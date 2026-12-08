import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  GatewayPassage,
  GatewayRequest,
  GatewayScope,
} from "../../src/library/gateways/contracts.ts";
import { createOllamaGateway } from "../../src/library/gateways/ollama.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261207);
const propertyOptions = { seed, numRuns: 50 };
// Each property compiles 50 Ajv schemas. Allow for full-suite parallel-worker
// contention while keeping every generated case, shrinking and seed replay.
const propertyTimeoutMs = 15_000;
console.log(`ollama gateway fast-check seed ${seed}`);

// Include JSON escapes, combining marks, non-Latin text and astral characters
// inside realistic evidence fragments rather than generating unrelated bytes.
const evidenceText = fc
  .array(
    fc.constantFrom(
      "The report is due ",
      "2026-12-16",
      "Room 204",
      "\n",
      "\t",
      '"quoted passage"',
      "backslash \\",
      "caf\u00e9",
      "e\u0301",
      "\u4e2d\u6587",
      "\u0627\u0644\u0645\u0648\u0639\u062f",
      "\u{1f9ea}",
      "\u2028",
      "\u0000",
    ),
    { minLength: 1, maxLength: 12 },
  )
  .map((parts) => parts.join(""));

const scope: fc.Arbitrary<GatewayScope> = fc.oneof(
  fc.record({ kind: fc.constant("course" as const), courseId: fc.uuid() }),
  fc.record({ kind: fc.constant("unfiled" as const), itemId: fc.uuid() }),
);

const passage: fc.Arbitrary<GatewayPassage> = fc
  .record({
    passageId: fc.uuid(),
    text: evidenceText,
    page: fc.integer({ min: 1, max: 500 }),
    start: fc.integer({ min: 0, max: 20_000 }),
    usePage: fc.boolean(),
  })
  .map(({ passageId, text, page, start, usePage }) => ({
    passageId,
    text,
    location: usePage
      ? { kind: "page" as const, page }
      : { kind: "range" as const, start, end: start + text.length },
  }));

type Fact = { passageId: string; subject: string; date: string };
type Facts = { facts: Fact[] };

function factSchema(passages: GatewayPassage[]): object {
  return {
    type: "object",
    additionalProperties: false,
    required: ["facts"],
    properties: {
      facts: {
        type: "array",
        maxItems: 4,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["passageId", "subject", "date"],
          properties: {
            passageId: {
              type: "string",
              enum: passages.map((item) => item.passageId),
            },
            subject: { type: "string" },
            date: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
          },
        },
      },
    },
  };
}

const request: fc.Arbitrary<GatewayRequest> = fc
  .record({
    scope,
    prompt: evidenceText,
    passages: fc.uniqueArray(passage, {
      minLength: 1,
      maxLength: 5,
      selector: (item) => item.passageId,
    }),
  })
  .map((value) => ({ ...value, schema: factSchema(value.passages) }));

const day = fc
  .tuple(
    fc.integer({ min: 2024, max: 2030 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  )
  .map(([year, month, date]) =>
    [year, String(month).padStart(2, "0"), String(date).padStart(2, "0")].join("-"),
  );

const scenario = request.chain((req) =>
  fc
    .array(
      fc.record({
        passageId: fc.constantFrom(...req.passages.map((item) => item.passageId)),
        subject: evidenceText,
        date: day,
      }),
      { maxLength: 4 },
    )
    .map((facts) => ({ req, data: { facts } })),
);

function outputEnvelope(data: unknown): Response {
  return new Response(
    JSON.stringify({
      model: "synthetic-local-model",
      response: JSON.stringify(data),
      done: true,
      done_reason: "stop",
    }),
    { headers: { "Content-Type": "application/json" } },
  );
}

describe("property: local gateway JSON and schema boundaries", () => {
  it("round-trips scoped evidence, stable IDs, locations and the schema exactly", async () => {
    await fc.assert(
      fc.asyncProperty(request, async (req) => {
        let sent: Record<string, unknown> | undefined;
        const gateway = createOllamaGateway({
          fetch: async (_url, init) => {
            sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
            return outputEnvelope({ facts: [] });
          },
        });
        expect((await gateway.generate<Facts>(req)).status).toBe("ok");
        expect(sent).toBeDefined();
        expect(JSON.parse(sent!.prompt as string)).toEqual({
          task: req.prompt,
          scope: req.scope,
          passages: req.passages,
          outputSchema: req.schema,
        });
        expect(sent!.format).toEqual(req.schema);
        expect(sent!.stream).toBe(false);
      }),
      propertyOptions,
    );
  }, propertyTimeoutMs);

  it("retains generated schema-valid facts through both JSON envelopes", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async ({ req, data }) => {
        const gateway = createOllamaGateway({
          fetch: async () => outputEnvelope(data),
        });
        expect(await gateway.generate<Facts>(req)).toEqual({
          status: "ok",
          data,
          model: "synthetic-local-model",
        });
      }),
      propertyOptions,
    );
  }, propertyTimeoutMs);

  it("never accepts a fact whose date has a non-string JSON type", async () => {
    const malformedDate = fc.oneof(
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.array(fc.integer(), { maxLength: 3 }),
      fc.record({ unexpected: fc.integer() }),
    );
    await fc.assert(
      fc.asyncProperty(request, malformedDate, async (req, date) => {
        const gateway = createOllamaGateway({
          fetch: async () =>
            outputEnvelope({
              facts: [
                {
                  passageId: req.passages[0]!.passageId,
                  subject: "assignment-2:deadline",
                  date,
                },
              ],
            }),
        });
        const result = await gateway.generate<Facts>(req);
        expect(result.status).toBe("invalid_output");
        expect(result).not.toHaveProperty("data");
      }),
      propertyOptions,
    );
  }, propertyTimeoutMs);
});
