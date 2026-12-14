import type { PassageLocation } from "../domain.ts";

// The model gateway contract agreed on issue 14 (Chloe's question 4).
// Callers pass data in; the gateway has no database, save, filing, or retry access.

// Facts and summaries use a course scope (single or multi-course selection)
// with passages from those courses only. Filing suggestions use the unfiled
// scope with passages from that one file only.
export type GatewayScope =
  | { kind: "course"; courseId: string }
  | { kind: "courses"; courseIds: string[] }
  | { kind: "unfiled"; itemId: string };

export type GatewayPassage = {
  passageId: string;
  text: string;
  location: PassageLocation;
};

export type GatewayRequest = {
  scope: GatewayScope;
  prompt: string;
  passages: GatewayPassage[];
  // JSON Schema the answer must match.
  schema: object;
};

// `unavailable`: the model is off, missing, or timed out. Callers use the no-model path.
// `invalid_output`: the model answered, but not valid JSON for the schema. Callers show an error.
export type GatewayResult<T> =
  | { status: "ok"; data: T; model: string }
  | { status: "unavailable"; reason: string }
  | { status: "invalid_output"; reason: string };

export interface ModelGateway {
  // Never throws. Every failure resolves to `unavailable` or `invalid_output`.
  generate<T>(req: GatewayRequest): Promise<GatewayResult<T>>;
  // Optional preflight wire-budget check using this gateway's configured limits.
  fits?(req: GatewayRequest): boolean;
}
