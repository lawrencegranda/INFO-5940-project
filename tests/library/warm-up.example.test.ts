import { describe, expect, it, vi } from "vitest";
import { createOllamaGateway, warmUpOllamaModel } from "../../src/library/gateways/ollama.ts";

describe("warming the model", () => {
  it("posts a one-token request with a keep_alive so the model stays resident", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ response: "ready", done: true }));
    const ready = await warmUpOllamaModel({ model: "gemma3:4b", fetch });
    expect(ready).toBe(true);
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toContain("/api/generate");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("gemma3:4b");
    expect(body.stream).toBe(false);
    expect(body.options.num_predict).toBe(1);
    expect(body.keep_alive).toBe("30m");
  });

  it("reports a model that is not running without throwing", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error("connection refused");
    });
    expect(await warmUpOllamaModel({ model: "gemma3:4b", fetch })).toBe(false);
  });

  it("reports a refused warm-up without throwing", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("", { status: 500 }));
    expect(await warmUpOllamaModel({ model: "gemma3:4b", fetch })).toBe(false);
  });

  it("keeps the model resident on real requests too", async () => {
    let sent = "";
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      sent = String(init?.body);
      return Response.json({
        response: JSON.stringify({ facts: [] }),
        model: "gemma3:4b",
        done: true,
      });
    });
    const gateway = createOllamaGateway({ model: "gemma3:4b", fetch });
    await gateway.generate({
      scope: { kind: "course", courseId: "x" },
      prompt: "Find course facts.",
      passages: [{ passageId: "0", text: "Assignment 2 is due Oct 1.", location: { kind: "range", start: 0, end: 24 } }],
      schema: {
        type: "object",
        required: ["facts"],
        additionalProperties: false,
        properties: { facts: { type: "array", items: { type: "object" } } },
      },
    });
    expect(JSON.parse(sent).keep_alive).toBe("30m");
  });

  it("refuses an empty keepAlive instead of sending it to Ollama", async () => {
    // Ollama answers 400 for an invalid duration, which would make every fact
    // build fall back to rule facts only, with no config-time error.
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ facts: [] }));
    const gateway = createOllamaGateway({ model: "gemma3:4b", keepAlive: "", fetch });
    const result = await gateway.generate({
      scope: { kind: "course", courseId: "x" },
      prompt: "Find course facts.",
      passages: [{ passageId: "0", text: "Assignment 2 is due Oct 1.", location: { kind: "range", start: 0, end: 24 } }],
      schema: {
        type: "object",
        required: ["facts"],
        additionalProperties: false,
        properties: { facts: { type: "array", items: { type: "object" } } },
      },
    });
    expect(result.status).toBe("unavailable");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the default when a caller passes an explicit undefined", async () => {
    // A caller spreading a partial config can pass `keepAlive: undefined`, which
    // a plain spread would let override the default and drop keep_alive.
    let sent = "";
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      sent = String(init?.body);
      return Response.json({ response: JSON.stringify({ facts: [] }), model: "gemma3:4b", done: true });
    });
    const gateway = createOllamaGateway({ model: "gemma3:4b", keepAlive: undefined, fetch });
    await gateway.generate({
      scope: { kind: "course", courseId: "x" },
      prompt: "Find course facts.",
      passages: [{ passageId: "0", text: "Assignment 2 is due Oct 1.", location: { kind: "range", start: 0, end: 24 } }],
      schema: {
        type: "object",
        required: ["facts"],
        additionalProperties: false,
        properties: { facts: { type: "array", items: { type: "object" } } },
      },
    });
    expect(JSON.parse(sent).keep_alive).toBe("30m");
  });
});
