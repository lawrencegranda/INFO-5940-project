import type {
  GatewayRequest,
  GatewayResult,
  ModelGateway,
} from "./contracts.ts";

// A test double for ModelGateway. It never calls a model or the network, and it
// does not check answers against the request's schema: `ok` data is returned as
// given, so a test can supply a wrong but well-formed answer (for example a
// wrong date). It is not Gate 2.
//
// Example:
//   const gateway = fakeGateway.ok((req) =>
//     req.prompt.includes("deadline") ? { date: "2026-12-16" } : { date: null },
//   );
//   const result = await gateway.generate<{ date: string | null }>(request);
//   gateway.calls; // every request the fake received, in order

export const FAKE_MODEL = "fake-model";

export type FakeAnswer = (req: GatewayRequest) => GatewayResult<unknown>;

export type FakeModelGateway = ModelGateway & {
  readonly calls: readonly GatewayRequest[];
};

export function createFakeGateway(answer: FakeAnswer): FakeModelGateway {
  const calls: GatewayRequest[] = [];
  return {
    calls,
    async generate<T>(req: GatewayRequest): Promise<GatewayResult<T>> {
      calls.push(req);
      try {
        return answer(req) as GatewayResult<T>;
      } catch (error) {
        // Keep the gateway promise: a failing answer function is reported, not thrown.
        return {
          status: "invalid_output",
          reason: `fake answer failed: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
  };
}

export const fakeGateway = {
  // `data` is either a fixed answer or a function of the request, so a test can
  // return a different answer for each prompt.
  ok<T>(
    data: T | ((req: GatewayRequest) => T),
    model: string = FAKE_MODEL,
  ): FakeModelGateway {
    return createFakeGateway((req) => ({
      status: "ok",
      data:
        typeof data === "function"
          ? (data as (req: GatewayRequest) => T)(req)
          : data,
      model,
    }));
  },

  unavailable(reason = "fake: the model is not connected"): FakeModelGateway {
    return createFakeGateway(() => ({ status: "unavailable", reason }));
  },

  invalidOutput(
    reason = "fake: the output did not match the schema",
  ): FakeModelGateway {
    return createFakeGateway(() => ({ status: "invalid_output", reason }));
  },

  // Full control, for example `ok` for one prompt and `unavailable` for another.
  from(answer: FakeAnswer): FakeModelGateway {
    return createFakeGateway(answer);
  },
};
