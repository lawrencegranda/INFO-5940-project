// C-09 document summaries (Step 10; rules 28, 30; US-11, US-25).
// Drafts a summary of one document version from its citable passages. It opens
// no database: the caller saves a drafted summary with `store.saveSummary`.
// A summary is a derived draft. It cites passages and never replaces them.

import type { PassageDraft } from "../domain.ts";
import type { GatewayPassage, ModelGateway } from "../gateways/contracts.ts";
import type { GatewayRequest } from "../gateways/contracts.ts";
import { splitPassagesToFit } from "../gateways/fit-passages.ts";
import type { SummaryDraft } from "../store.ts";

export type SummaryInput = {
  courseId: string;
  // The citable passages of one version, in order (`listCitablePassages`).
  passages: PassageDraft[];
};

export type SummaryResult =
  | { status: "drafted"; summary: SummaryDraft }
  // The model is off or missing: no summary, and nothing to show as an error.
  | { status: "no-model" }
  // The model answered but the answer is unusable: nothing is saved, show `error`.
  | { status: "rejected"; error: string };

// A small local model reads a limited context, so long documents go in sections.
export const SECTION_CHARACTERS = 8_000;
export const MAX_SECTIONS = 8;
export const MAX_SUMMARY_CHARACTERS = 2_000;

export const SUMMARY_SCHEMA = {
  type: "object",
  required: ["summary", "passageIds"],
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    passageIds: { type: "array", items: { type: "string" } },
  },
} as const;

export const SUMMARY_PROMPT = [
  "Summarize these passages from one course document in at most five sentences.",
  "Use only what the passages say. Do not add advice or outside facts.",
  "In `passageIds`, list the id of every passage the summary uses.",
].join("\n");

// Consecutive passages, at most `limit` characters per section, never split.
// A single passage longer than the limit is a section on its own.
export function sections(passages: PassageDraft[], limit = SECTION_CHARACTERS): number[][] {
  const groups: number[][] = [];
  let current: number[] = [];
  let size = 0;
  passages.forEach((passage, index) => {
    if (current.length > 0 && size + passage.text.length > limit) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(index);
    size += passage.text.length;
  });
  if (current.length > 0) groups.push(current);
  return groups;
}

function rejected(reason: string): SummaryResult {
  return { status: "rejected", error: `The model's summary could not be used: ${reason}.` };
}

// Rule 28: the summary names at least one passage, and only passages it was sent.
function checkSection(
  data: unknown,
  sent: number[],
): { text: string; passages: number[] } | { reason: string } {
  if (typeof data !== "object" || data === null) return { reason: "the answer is not a summary" };
  const answer = data as Record<string, unknown>;
  if (typeof answer.summary !== "string" || !answer.summary.trim()) {
    return { reason: "the summary is empty" };
  }
  const text = answer.summary.trim();
  if (text.length > MAX_SUMMARY_CHARACTERS) {
    return { reason: `the summary is longer than ${MAX_SUMMARY_CHARACTERS} characters` };
  }
  if (!Array.isArray(answer.passageIds) || answer.passageIds.length === 0) {
    return { reason: "the summary cites no passage" };
  }
  const cited = new Set<number>();
  for (const id of answer.passageIds) {
    const index = typeof id === "string" && /^\d+$/.test(id) ? Number(id) : -1;
    if (!sent.includes(index)) return { reason: `passage ${String(id)} was not sent` };
    cited.add(index);
  }
  return { text, passages: [...cited] };
}

export async function draftSummary(
  input: SummaryInput,
  gateway: ModelGateway,
): Promise<SummaryResult> {
  if (input.passages.length === 0) {
    return { status: "rejected", error: "There is no stored text to summarize." };
  }
  const groups = sections(input.passages);
  if (groups.length > MAX_SECTIONS) {
    return {
      status: "rejected",
      error: "This document is too long to summarize with the local model.",
    };
  }

  const requests: GatewayRequest[] = [];
  for (const group of groups) {
    const passages: GatewayPassage[] = group.map((index) => ({
      passageId: String(index),
      text: input.passages[index].text,
      location: input.passages[index].location,
    }));
    const fitted = splitPassagesToFit(gateway, {
      scope: { kind: "course", courseId: input.courseId },
      prompt: SUMMARY_PROMPT,
      passages,
      schema: SUMMARY_SCHEMA,
    }, MAX_SECTIONS - requests.length);
    if (!fitted) return { status: "rejected", error: "This document is too long to summarize with the local model." };
    requests.push(...fitted);
  }
  const paragraphs: string[] = [];
  const cited = new Set<number>();
  let model = "";
  for (const request of requests) {
    let result;
    try {
      result = await gateway.generate<unknown>(request);
    } catch (error) {
      // The contract says the gateway never throws; treat a throw as no model.
      result = { status: "unavailable" as const, reason: String(error) };
    }
    if (result.status === "unavailable") return { status: "no-model" };
    if (result.status === "invalid_output") return rejected(result.reason);

    const checked = checkSection(result.data, request.passages.map((passage) => Number(passage.passageId)));
    if ("reason" in checked) return rejected(checked.reason);
    paragraphs.push(checked.text);
    for (const index of checked.passages) cited.add(index);
    model ||= result.model;
  }

  return {
    status: "drafted",
    summary: {
      text: paragraphs.join("\n\n"),
      passages: [...cited].sort((left, right) => left - right),
      model,
    },
  };
}
