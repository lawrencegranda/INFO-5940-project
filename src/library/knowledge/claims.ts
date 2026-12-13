// C-10 course facts (Step 9; rules 24, 25, 30; US-16, US-25).
// Drafts facts from the citable passages of one document version. It opens no
// database: the caller saves `facts` with `store.saveFacts`.

import type { PassageDraft } from "../domain.ts";
import type { GatewayPassage, ModelGateway } from "../gateways/contracts.ts";
import { fitPassagePrefix } from "../gateways/fit-passages.ts";
import type { FactDraft } from "../store.ts";
import type { PublisherRole } from "./precedence.ts";

export type FactKind = "deadline" | "exam-date" | "exam-place";

export type FactsInput = {
  courseId: string;
  // The citable passages of one version, in order (`listCitablePassages`).
  // A fact cites a passage by its position in this list.
  passages: PassageDraft[];
  // Who published the source, decided by the caller. Never from the authority note.
  role: PublisherRole;
  // The capture day, YYYY-MM-DD. A date without a year takes this year.
  capturedAt: string;
};

export type RejectedFact = { fact: unknown; reason: string };

export type FactsResult = {
  facts: FactDraft[];
  // Model facts that failed the passage check (rule 25). Not saved.
  rejected: RejectedFact[];
  // Shown to the student when the model answered but its answer was unusable.
  error: string | null;
  // The model that drafted facts, or null when only the rule path ran.
  model: string | null;
};

// ---------------------------------------------------------------- dates

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DATE_PATTERN =
  /\b(20\d{2})-(\d{2})-(\d{2})\b|\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d{2})\b)?/gi;

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

type DateMatch = {
  index: number;
  month: number;
  day: number;
  // Null when the text gives no year.
  year: number | null;
};

// Every date-shaped match in the text, in order, before a year is chosen.
function dateMatches(text: string): DateMatch[] {
  return [...text.matchAll(DATE_PATTERN)].map((match) =>
    match[1]
      ? { index: match.index, year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
      : {
          index: match.index,
          year: match[6] ? Number(match[6]) : null,
          month: MONTHS[match[4].slice(0, 3).toLowerCase()],
          day: Number(match[5]),
        },
  );
}

// Every valid date in the text, as YYYY-MM-DD, in the order it appears.
export function findDates(text: string, year: number): string[] {
  const dates: string[] = [];
  for (const match of text.matchAll(DATE_PATTERN)) {
    const date = match[1]
      ? isoDate(Number(match[1]), Number(match[2]), Number(match[3]))
      : isoDate(
          match[6] ? Number(match[6]) : year,
          MONTHS[match[4].slice(0, 3).toLowerCase()],
          Number(match[5]),
        );
    if (date) dates.push(date);
  }
  return dates;
}

// A value that is exactly one date, as YYYY-MM-DD; otherwise null.
function oneDate(value: string, year: number): string | null {
  const dates = findDates(value, year);
  return dates.length === 1 ? dates[0] : null;
}

// ---------------------------------------------------------------- subjects

const EXAM_NAME = /^(midterm|final-exam|(exam|prelim|quiz)-\d+)$/;

// "HW #3" -> "homework-3", "Midterm Exam" -> "midterm".
export function subjectName(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^hw-?(?=\d)/, "homework-")
    .replace(/^ps-?(?=\d)/, "problem-set-")
    .replace(/^midterm-exam$/, "midterm");
}

function dateKind(name: string): FactKind {
  return EXAM_NAME.test(name) ? "exam-date" : "deadline";
}

// ---------------------------------------------------------------- rule path

const DATE_WORDS =
  /\b(due|deadline|submit|submission|moved|extended|changed|rescheduled|postponed)\b/i;
const CHANGE_WORDS =
  /\b(moved|extended|changed|rescheduled|postponed|replaces|supersedes)\b/i;
// An item word, then at most one listed word ("Lab report 4"), then its number.
const ITEM_NAME =
  /\b(final\s+project|course\s+project|final\s+exam|midterm(?:\s+exam)?|(?:project|assignment|homework|hw|problem\s+set|ps|quiz|lab|exam|prelim|reading)(?:\s+(?:report|proposal|response|write-?up|draft|reflection|memo|essay|checkpoint|milestone|presentation|part))?\s*#?\s*\d+)\b/i;

// "not January 8", "instead of Dec 1", "rather than on Oct 7", "no longer due Nov 4",
// "not be held on Nov 4". "not due until Jan 8" keeps its date.
const RULED_OUT =
  /\b(?:not|instead\s+of|rather\s+than|no\s+longer)\s+(?:(?:be|due|held|on|by|the)\s+){0,3}$/i;

// The year among the dated year and its neighbours that puts the date closest
// to the dated date, so "December 28 to January 3, 2027" keeps 2026-12-28.
function closestYear(match: DateMatch, anchor: DateMatch & { year: number }): number {
  const target = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  return [anchor.year - 1, anchor.year, anchor.year + 1].reduce((best, year) =>
    Math.abs(Date.UTC(year, match.month - 1, match.day) - target) <
    Math.abs(Date.UTC(best, match.month - 1, match.day) - target)
      ? year
      : best,
  );
}

// The sentence's dates as YYYY-MM-DD, in order. A date without a year takes it
// from the nearest date in the sentence that has one, else from the save year.
function sentenceDates(
  sentence: string,
  saveYear: number,
): Array<{ date: string; ruledOut: boolean }> {
  const matches = dateMatches(sentence);
  const dated = matches.filter((match): match is DateMatch & { year: number } => match.year !== null);
  const dates: Array<{ date: string; ruledOut: boolean }> = [];
  for (const match of matches) {
    let year = match.year;
    if (year === null) {
      const anchor = [...dated].sort(
        (left, right) => Math.abs(left.index - match.index) - Math.abs(right.index - match.index),
      )[0];
      year = anchor ? closestYear(match, anchor) : saveYear;
    }
    const date = isoDate(year, match.month, match.day);
    if (date) dates.push({ date, ruledOut: RULED_OUT.test(sentence.slice(0, match.index)) });
  }
  return dates;
}

function sentences(text: string): string[] {
  return text.split(/\n+|(?<=[.!?])\s+/).filter((sentence) => sentence.trim());
}

// Deadline sentences with an item name and a date, without a model.
export function ruleFacts(input: FactsInput): FactDraft[] {
  const year = Number(input.capturedAt.slice(0, 4));
  const facts: FactDraft[] = [];
  input.passages.forEach((passage, index) => {
    for (const sentence of sentences(passage.text)) {
      if (!DATE_WORDS.test(sentence)) continue;
      const item = ITEM_NAME.exec(sentence);
      if (!item) continue;
      const dates = sentenceDates(sentence, year);
      const remaining = dates.filter((date) => !date.ruledOut).map((date) => date.date);
      if (remaining.length === 0) continue;
      const change = CHANGE_WORDS.test(sentence);
      // Without a change word, two remaining dates cannot be told apart.
      if (!change && remaining.length > 1) continue;
      const name = subjectName(item[1]);
      const value = remaining[remaining.length - 1];
      const fact: FactDraft = {
        subject: `${name}:${dateKind(name)}`,
        value,
        role: input.role,
        passage: index,
        capturedAt: input.capturedAt,
        origin: "rule",
      };
      // "moved from November 20 to November 22": the first date is replaced.
      if (change && dates[0].date !== value) fact.replaces = dates[0].date;
      facts.push(fact);
    }
  });
  return unique(facts);
}

// ---------------------------------------------------------------- model path

type ModelFact = {
  subject: string;
  kind: FactKind;
  value: string;
  replaces: string | null;
  passageId: string;
};

export const FACT_SCHEMA = {
  type: "object",
  required: ["facts"],
  additionalProperties: false,
  properties: {
    facts: {
      type: "array",
      items: {
        type: "object",
        required: ["subject", "kind", "value", "replaces", "passageId"],
        additionalProperties: false,
        properties: {
          subject: { type: "string" },
          kind: { type: "string", enum: ["deadline", "exam-date", "exam-place"] },
          value: { type: "string" },
          replaces: { type: ["string", "null"] },
          passageId: { type: "string" },
        },
      },
    },
  },
} as const;

export const FACT_PROMPT = [
  "Find course facts in the passages: assignment and project deadlines, exam dates, and exam places.",
  "Return one fact per item and kind, with the item's name as `subject` (for example \"Assignment 2\" or \"Midterm\").",
  "`kind` is deadline, exam-date, or exam-place. For a date, give `value` as YYYY-MM-DD.",
  "If the passage changes an earlier value, put the earlier value in `replaces`; otherwise null.",
  "`passageId` is the id of the one passage that states the fact. Use only what the passages say.",
].join("\n");

function normalText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function isModelFact(value: unknown): value is ModelFact {
  if (typeof value !== "object" || value === null) return false;
  const fact = value as Record<string, unknown>;
  return (
    typeof fact.subject === "string" &&
    (fact.kind === "deadline" || fact.kind === "exam-date" || fact.kind === "exam-place") &&
    typeof fact.value === "string" &&
    (fact.replaces === null || fact.replaces === undefined || typeof fact.replaces === "string") &&
    typeof fact.passageId === "string"
  );
}

// Rule 25: a model fact must cite a passage, and its values must be in it.
function checkModelFact(
  raw: unknown,
  input: FactsInput,
  year: number,
): { fact: FactDraft } | { reason: string } {
  if (!isModelFact(raw)) return { reason: "The answer is not a fact." };
  if (!/^\d+$/.test(raw.passageId) || Number(raw.passageId) >= input.passages.length) {
    return { reason: `Passage ${raw.passageId} is not one of this document's passages.` };
  }
  const index = Number(raw.passageId);
  const passage = input.passages[index].text;
  const name = subjectName(raw.subject);
  if (!name) return { reason: "The fact names no subject." };

  let kind: FactKind;
  let value: string;
  let replaces: string | undefined;
  if (raw.kind === "exam-place") {
    kind = "exam-place";
    value = raw.value.trim();
    if (!value || !normalText(passage).includes(normalText(value))) {
      return { reason: `"${raw.value}" is not in passage ${index}.` };
    }
    if (raw.replaces) {
      if (!normalText(passage).includes(normalText(raw.replaces))) {
        return { reason: `"${raw.replaces}" is not in passage ${index}.` };
      }
      replaces = raw.replaces.trim();
    }
  } else {
    kind = dateKind(name);
    const inPassage = findDates(passage, year);
    const date = oneDate(raw.value, year);
    if (!date) return { reason: `"${raw.value}" is not a date.` };
    if (!inPassage.includes(date)) {
      return { reason: `The date ${date} is not in passage ${index}.` };
    }
    value = date;
    if (raw.replaces) {
      const earlier = oneDate(raw.replaces, year);
      if (!earlier || !inPassage.includes(earlier)) {
        return { reason: `The earlier date "${raw.replaces}" is not in passage ${index}.` };
      }
      replaces = earlier;
    }
  }

  const fact: FactDraft = {
    subject: `${name}:${kind}`,
    value,
    role: input.role,
    passage: index,
    capturedAt: input.capturedAt,
    origin: "model",
  };
  if (replaces !== undefined && replaces !== value) fact.replaces = replaces;
  return { fact };
}

// ---------------------------------------------------------------- both

function factKey(fact: FactDraft): string {
  return `${fact.subject}\u0000${fact.value}\u0000${fact.passage}`;
}

// The first fact with a subject, value, and passage is kept; rule facts come first.
function unique(facts: FactDraft[]): FactDraft[] {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const key = factKey(fact);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Rule facts always; model facts that pass the passage check when the model
// answers. `unavailable` keeps the rule facts with no error (the no-model path).
// `invalid_output` keeps the rule facts and reports the error.
export async function draftFacts(
  input: FactsInput,
  gateway: ModelGateway,
): Promise<FactsResult> {
  const rules = ruleFacts(input);
  if (input.passages.length === 0) {
    return { facts: rules, rejected: [], error: null, model: null };
  }

  const passages: GatewayPassage[] = input.passages.map((passage, index) => ({
    passageId: String(index),
    text: passage.text,
    location: passage.location,
  }));
  let result;
  let deliveredInput = input;
  try {
    const request = fitPassagePrefix(gateway, {
      scope: { kind: "course", courseId: input.courseId },
      prompt: FACT_PROMPT,
      passages,
      schema: FACT_SCHEMA,
    });
    if (!request) {
      return { facts: rules, rejected: [], error: "The saved passages exceed the local model context. Facts found without the model are kept.", model: null };
    }
    if (request.passages.length !== passages.length) {
      deliveredInput = { ...input, passages: input.passages.slice(0, request.passages.length) };
    }
    result = await gateway.generate<{ facts: unknown }>(request);
  } catch (error) {
    // The contract says the gateway never throws; treat a throw as no model.
    result = { status: "unavailable" as const, reason: String(error) };
  }

  if (result.status === "unavailable") {
    return { facts: rules, rejected: [], error: null, model: null };
  }
  const answer = result.status === "ok" ? result.data : null;
  if (
    result.status === "invalid_output" ||
    typeof answer !== "object" ||
    answer === null ||
    !Array.isArray(answer.facts)
  ) {
    const reason =
      result.status === "invalid_output" ? result.reason : "the answer has no list of facts";
    return {
      facts: rules,
      rejected: [],
      error: `The model's course facts could not be used: ${reason}. Facts found without the model are kept.`,
      model: null,
    };
  }

  const year = Number(input.capturedAt.slice(0, 4));
  const accepted: FactDraft[] = [];
  const rejected: RejectedFact[] = [];
  for (const raw of answer.facts) {
    const checked = checkModelFact(raw, deliveredInput, year);
    if ("fact" in checked) accepted.push(checked.fact);
    else rejected.push({ fact: raw, reason: checked.reason });
  }
  return {
    facts: unique([...rules, ...accepted]),
    rejected,
    error: deliveredInput === input ? null : "The local model read only the passages that fit its context. Facts found without the model are kept for the whole file.",
    model: result.model,
  };
}
