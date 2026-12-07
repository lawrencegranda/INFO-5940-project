import { describe, expect, it } from "vitest";
import type {
  GatewayRequest,
  GatewayResult,
  ModelGateway,
} from "../../src/library/gateways/contracts.ts";
import {
  FAKE_MODEL,
  createFakeGateway,
  fakeGateway,
} from "../../src/library/gateways/fake.ts";

const schema = {
  type: "object",
  properties: { date: { type: "string" } },
  required: ["date"],
};

function courseRequest(prompt: string): GatewayRequest {
  return {
    scope: { kind: "course", courseId: "course-1" },
    prompt,
    passages: [
      {
        passageId: "passage-1",
        text: "Project report due December 11.",
        location: { kind: "page", page: 3 },
      },
    ],
    schema,
  };
}

const unfiledRequest: GatewayRequest = {
  scope: { kind: "unfiled", itemId: "item-1" },
  prompt: "Which existing course is this file for?",
  passages: [
    {
      passageId: "passage-9",
      text: "INFO 5940 syllabus",
      location: { kind: "range", start: 0, end: 18 },
    },
  ],
  schema: { type: "object" },
};

describe("fake model gateway", () => {
  it("returns a fixed ok answer with the fake model name", async () => {
    const gateway = fakeGateway.ok({ date: "2026-12-16" });
    const result = await gateway.generate<{ date: string }>(
      courseRequest("When is the project due?"),
    );
    expect(result).toEqual({
      status: "ok",
      data: { date: "2026-12-16" },
      model: FAKE_MODEL,
    });
  });

  it("answers per prompt when ok is given a function, including a wrong date", async () => {
    const gateway = fakeGateway.ok((req: GatewayRequest) =>
      req.prompt.includes("report")
        ? { date: "2026-12-12" } // deliberately wrong: the passage says December 11
        : { date: "2026-12-16" },
    );
    const report = await gateway.generate<{ date: string }>(
      courseRequest("When is the report due?"),
    );
    const video = await gateway.generate<{ date: string }>(
      courseRequest("When is the video due?"),
    );
    expect(report).toEqual({
      status: "ok",
      data: { date: "2026-12-12" },
      model: FAKE_MODEL,
    });
    expect(video).toEqual({
      status: "ok",
      data: { date: "2026-12-16" },
      model: FAKE_MODEL,
    });
  });

  it("reports unavailable with a reason", async () => {
    const result = await fakeGateway
      .unavailable("Ollama is not running")
      .generate(courseRequest("Summarize"));
    expect(result).toEqual({
      status: "unavailable",
      reason: "Ollama is not running",
    });
  });

  it("reports invalid_output, separate from unavailable", async () => {
    const result = await fakeGateway
      .invalidOutput()
      .generate(courseRequest("Summarize"));
    expect(result.status).toBe("invalid_output");
  });

  it("turns a failing answer function into invalid_output instead of throwing", async () => {
    const gateway = fakeGateway.ok((): { date: string } => {
      throw new Error("no answer for this prompt");
    });
    const result = await gateway.generate(courseRequest("Anything"));
    expect(result).toEqual({
      status: "invalid_output",
      reason: "fake answer failed: no answer for this prompt",
    });
  });

  it("records every request in order, for both scopes", async () => {
    const gateway = fakeGateway.ok({ date: "2026-12-16" });
    const first = courseRequest("First");
    await gateway.generate(first);
    await gateway.generate(unfiledRequest);
    expect(gateway.calls).toHaveLength(2);
    expect(gateway.calls[0]).toBe(first);
    expect(gateway.calls[1]?.scope).toEqual({
      kind: "unfiled",
      itemId: "item-1",
    });
  });

  it("lets a test mix results by request with from()", async () => {
    const gateway: ModelGateway = createFakeGateway(
      (req): GatewayResult<unknown> =>
        req.scope.kind === "unfiled"
          ? { status: "unavailable", reason: "manual filing" }
          : { status: "ok", data: { date: "2026-12-16" }, model: FAKE_MODEL },
    );
    expect((await gateway.generate(unfiledRequest)).status).toBe(
      "unavailable",
    );
    expect((await gateway.generate(courseRequest("Due?"))).status).toBe("ok");
    expect(fakeGateway.from).toBeTypeOf("function");
  });
});
