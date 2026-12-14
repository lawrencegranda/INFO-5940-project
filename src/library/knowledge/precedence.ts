// C-10 precedence view. Pure and read-only: it never calls a model, reads the
// database, or writes anything (rules 25-27, 30, 31; US-15, US-17, US-18).

// Who published the source, as established by saved evidence. The document's
// authority note is a student label and never sets "instructor" (rule 31).
export type PublisherRole = "instructor" | "student" | "unknown";

export type Claim = {
  id: string;
  courseId: string;
  // What the claim is about, as an exact key such as "assignment-2:deadline".
  // Claims are compared only when their subjects are equal. Similar wording
  // alone never merges two subjects (rule 26).
  subject: string;
  value: string;
  role: PublisherRole;
  // Set only when the source explicitly changes this subject from an earlier
  // value, for example "Assignment 2 moves from November 20 to November 22".
  replaces?: string;
  source: {
    documentId: string;
    versionId: string;
    passage: number;
    textReadId?: string;
    passageId?: string;
  };
  capturedAt: string;
};

// Generic over the claim type so a caller's extra fields, such as a stored
// fact's quote, stay in the result. The behaviour does not depend on them.
export type PrecedenceResult<C extends Claim = Claim> =
  | {
      kind: "applies";
      subject: string;
      claim: C;
      // Other current claims that give the same value.
      agreeing: C[];
      // Claims an instructor update explicitly replaced. They stay inspectable.
      superseded: C[];
      // Non-instructor claims that disagree. Shown, never authoritative.
      disagreements: C[];
    }
  | {
      kind: "conflict";
      subject: string;
      // Current competing claims, each with its own source.
      claims: C[];
      superseded: C[];
    };

const ROLE_RANK: Record<PublisherRole, number> = { instructor: 0, student: 1, unknown: 2 };

function byId(left: Claim, right: Claim): number {
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

// Updates first, then by id, so the chosen claim never depends on input order.
function preferred(left: Claim, right: Claim): number {
  const update = Number(right.replaces !== undefined) - Number(left.replaces !== undefined);
  return update !== 0 ? update : byId(left, right);
}

function distinctValues(claims: Claim[]): Set<string> {
  return new Set(claims.map((claim) => claim.value));
}

function evaluateSubject<C extends Claim>(subject: string, claims: C[]): PrecedenceResult<C> {
  const instructor = claims.filter((claim) => claim.role === "instructor");

  // Only an instructor claim that explicitly names the old value replaces it.
  // Capture time plays no part, so a later recapture of the old syllabus does
  // not reverse an update (US-17).
  const replaced = new Set(
    instructor
      .filter((claim) => claim.replaces !== undefined && claim.replaces !== claim.value)
      .map((claim) => claim.replaces as string),
  );
  const isReplaced = (claim: C) => replaced.has(claim.value);

  const superseded = claims.filter(isReplaced).sort(byId);
  const currentInstructor = instructor.filter((claim) => !isReplaced(claim));
  const others = claims.filter((claim) => claim.role !== "instructor" && !isReplaced(claim));

  // Instructor evidence decides when it exists. A student note or an unknown
  // source never overrides it (rule 26).
  if (instructor.length > 0) {
    // Every instructor value replaced, for example by updates that undo each
    // other: nothing is established, so every claim competes.
    if (currentInstructor.length === 0) {
      return { kind: "conflict", subject, claims: [...claims].sort(byId), superseded: [] };
    }
    if (distinctValues(currentInstructor).size > 1) {
      return {
        kind: "conflict",
        subject,
        claims: [...currentInstructor, ...others].sort(byId),
        superseded,
      };
    }
    const [claim, ...rest] = [...currentInstructor].sort(preferred);
    return {
      kind: "applies",
      subject,
      claim,
      agreeing: [...rest, ...others.filter((other) => other.value === claim.value)].sort(byId),
      superseded,
      disagreements: others.filter((other) => other.value !== claim.value).sort(byId),
    };
  }

  // No instructor evidence: agreement is reported, disagreement stays open.
  if (distinctValues(others).size > 1) {
    return { kind: "conflict", subject, claims: [...others].sort(byId), superseded: [] };
  }
  const [claim, ...rest] = [...others].sort(
    (left, right) => ROLE_RANK[left.role] - ROLE_RANK[right.role] || byId(left, right),
  );
  return { kind: "applies", subject, claim, agreeing: rest, superseded: [], disagreements: [] };
}

// Which claim applies for each subject in one course, or which claims stay an
// open conflict. Claims from other courses are ignored (rule 30).
export function precedenceView<C extends Claim>(courseId: string, claims: C[]): PrecedenceResult<C>[] {
  const bySubject = new Map<string, C[]>();
  for (const claim of claims) {
    if (claim.courseId !== courseId) continue;
    const group = bySubject.get(claim.subject) ?? [];
    group.push(claim);
    bySubject.set(claim.subject, group);
  }
  return [...bySubject.keys()]
    .sort()
    .map((subject) => evaluateSubject(subject, bySubject.get(subject) as C[]));
}
