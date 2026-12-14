// Mochi, the Ask buddy (ask-buddy.md): a pixel-art hamster that keeps the
// student company while the local model writes an answer. It only appears in
// four moments: waiting, still going after 30 s, the answer arriving and the
// model being off. Errors and "nothing matches" stay plain.
//
// Everything except the wheel is drawn on one 30 x 30 grid, so every line is
// one pixel. Each pose stacks its frames in the same place; CSS keyframes in
// styles.css show one at a time. With reduced motion only the `static` frame
// shows. The art is decoration: it is hidden from screen readers, and the
// card's own title says what is really happening.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { differs, itemName, nextDate, shortDay, type CourseItem } from "./view.ts";

export type BuddyPose = "waiting" | "running" | "holding" | "napping";

// After this long a wait switches from sitting to the wheel.
export const STILL_GOING_MS = 30_000;
// How often the line under the title changes.
export const LINE_MS = 7_000;
// The line shown when the lines don't rotate (reduced motion), and the one
// every rotation comes back to: it is the useful one.
export const STAY_LINE = "You can switch pages or courses; Mochi will hold on to your answer.";

export function buddyPose(elapsedMs: number): "waiting" | "running" {
  return elapsedMs >= STILL_GOING_MS ? "running" : "waiting";
}

// One real upcoming date of the course, for the waiting lines. Only an item
// still ahead whose files all give the same date, and only when the files
// call it due (or it is an exam), so the line never picks between dates or
// calls something due that the files don't.
export function upcomingLine(items: readonly CourseItem[], today: string): string | null {
  const ahead = items
    .filter((item) => !differs(item))
    .map((item) => ({ item, date: nextDate(item, today) }))
    .filter((entry): entry is { item: CourseItem; date: string } => entry.date !== null)
    .sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0));
  for (const { item, date } of ahead) {
    const name = capitalise(itemName(item.key));
    if (item.exam) return `Meanwhile: ${name} is on ${shortDay(date, today)}.`;
    const saysDue = item.dates.some((group) => group.claims.some((claim) => /\bdue\b/i.test(claim.quote)));
    if (saysDue) return `Meanwhile: ${name} is due ${shortDay(date, today)}.`;
  }
  return null;
}

function capitalise(text: string): string {
  return text === "" ? text : text[0].toUpperCase() + text.slice(1);
}

// The honest lines under the waiting title. None names or counts a step.
export function waitingLines(pose: "waiting" | "running", place: string, upcoming: string | null): string[] {
  if (pose === "running") {
    return ["Still going. Local models take their time.", "Cheeks full. Almost there, probably.", STAY_LINE];
  }
  return [
    `Mochi is rummaging through ${place}.`,
    "It all runs on this laptop, so nothing leaves it.",
    STAY_LINE,
    ...(upcoming ? [upcoming] : []),
  ];
}

function prefersLessMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// The line under the waiting title: one sentence at a time, fading to the
// next every `everyMs`. Under reduced motion it stays on STAY_LINE. A new set
// of lines (the wait passed 30 s) starts again from its first.
export function useRotatingLine(lines: readonly string[], everyMs = LINE_MS): { text: string; out: boolean } {
  const still = prefersLessMotion();
  const key = lines.join("\n");
  const [state, setState] = useState({ key, index: 0, out: false });
  const current = state.key === key ? state : { key, index: 0, out: false };
  useEffect(() => {
    if (still || lines.length < 2) return;
    let fade: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      setState((previous) => ({ ...(previous.key === key ? previous : { key, index: 0 }), out: true }));
      fade = setTimeout(() => {
        setState((previous) => ({
          key,
          index: ((previous.key === key ? previous.index : 0) + 1) % lines.length,
          out: false,
        }));
      }, 400);
    }, everyMs);
    return () => {
      clearInterval(timer);
      if (fade !== undefined) clearTimeout(fade);
    };
    // `key` stands for `lines`, so a re-render with equal lines keeps the timer.
  }, [key, still, everyMs]);
  if (still) return { text: STAY_LINE, out: false };
  return { text: lines[current.index % lines.length] ?? "", out: current.out };
}

// Answers whose hop has already played in this page session. Ask isn't
// saved, so neither is this: reloading clears both.
const hopped = new Set<string>();

// For tests: start a fresh page session.
export function forgetHops(): void {
  hopped.clear();
}

// True the first time an answer is shown; the hop plays only then. The answer
// is marked once it has been on screen, so a re-render doesn't use it up.
export function useFirstShowing(questionId: string): boolean {
  const [first] = useState(() => !hopped.has(questionId));
  useEffect(() => {
    hopped.add(questionId);
  }, [questionId]);
  return first;
}

// ---- Sprites --------------------------------------------------------------------

const PALETTE: Record<string, string> = {
  o: "var(--mochi-ink)",
  f: "#e9a55b",
  w: "#fff4e2",
  p: "#f29aa3",
  e: "#1b1210",
  h: "#ffffff",
  n: "#ffffff",
  c: "var(--mochi-c)",
  k: "var(--mochi-c-light)",
  g: "var(--muted)",
  a: "var(--accent)",
  s: "color-mix(in srgb, var(--text) 9%, transparent)",
};

type Cell = readonly [x: number, y: number, colour: string];

function layer(rows: readonly string[], ox: number, oy: number): Cell[] {
  const out: Cell[] = [];
  rows.forEach((row, r) => {
    [...row].forEach((ch, col) => {
      if (ch !== "." && PALETTE[ch]) out.push([ox + col, oy + r, PALETTE[ch]]);
    });
  });
  return out;
}

const shadow = (x: number, y: number, width: number): Cell[] =>
  Array.from({ length: width }, (_, i) => [x + i, y, PALETTE.s] as const);

function Pixels(props: { cells: readonly Cell[] }) {
  return (
    <>
      {props.cells.map(([x, y, fill]) => (
        <rect key={`${x},${y}`} x={x} y={y} width={1.02} height={1.02} fill={fill} />
      ))}
    </>
  );
}

// Front, sitting: 18 wide.
const HEAD = ["....oo......oo....", "...opfo....ofpo...", "...offooooooffo...", "..offffffffffffo.."];
const EYES_OPEN = ["..offheffffheffo..", "..offeeffffeeffo.."];
const EYES_SHUT = ["..offffffffffffo..", "..offooffffooffo.."];
const EYES_LOOK = ["..ofheffffhefffo..", "..ofeeffffeefffo.."];
const HAPPY_EYES = ["..offoffffffoffo..", "..ofofoffffofofo.."];
const FACE = ["..owwwffppffwwwo..", "..owwwwwoowwwwwo..", "..owwwwwwwwwwwwo.."];
const FACE_PUFF = [".owwwwffppffwwwwo.", "owwwwwwwoowwwwwwwo", "owwwwwwwwwwwwwwwwo", ".owwwwwwwwwwwwwwo."];
const BODY = [
  "..offwwwwwwwwffo..",
  ".offwwwwwwwwwwffo.",
  ".offwwpwwwwpwwffo.",
  ".offwwwwwwwwwwffo.",
  "..offwwwwwwwwffo..",
  "...oopoooooopoo...",
];
const BODY_UP = BODY.map((row, i) => (i === 2 ? ".offwwwwwwwwwwffo." : row));
const front = (eyes: readonly string[], puff: boolean) => [
  ...HEAD,
  ...eyes,
  ...(puff ? FACE_PUFF : FACE),
  ...(puff ? BODY.slice(1) : BODY),
];

// Side view for the wheel, cheeks full: 15 wide.
const SIDE = [
  "......oo.oo....",
  ".....opoopo....",
  "...oooffffffo..",
  "..offffffffefo.",
  ".offffffffffpo.",
  ".offfffffwwwwwo",
  ".offfffwwwwwwwo",
  "..offfwwwwwwo..",
  "...oooooooo....",
];
const FEET_A = "...o.o..o.o....";
const FEET_B = "....o.o..o.o...";

const STASH = [".ooooooo.", ".onkknno.", "oooooooo.", "onkkkkno.", ".oooooooo", ".onkkkkno", ".oooooooo"];
const SCRAP = ["ooo", "oco", "ooo"];
const NOTE = ["oooooooooo", "onnnnnnnno", "onccccccno", "onnnnnnnno", "onccccnnno", "onnnnnnnno", "oooooooooo"];
const PAW = ["oo", "op"];
const PAW_RIGHT = PAW.map((row) => [...row].reverse().join(""));
const SPARK = [".c.", "ccc", ".c."];
const Z = ["ggggg", "...g.", "..g..", ".g...", "ggggg"];
const WIDE_STASH = [
  "..oooooooooooooo..",
  "..onkknnnkkknnno..",
  ".oooooooooooooooo.",
  ".onkkkknnnnkkknno.",
  "oooooooooooooooooo",
  "onkkknnnnkkkkknnno",
  "oooooooooooooooooo",
];
const LOAF_BODY = [".offwwwwwwwwwwffo.", "offfwwwwwwwwwwfffo", ".oooooooooooooooo."];

// Built once: the sprites never change, only which frame shows.
const SIT_X = 1;
const SIT_Y = 12;
const SITTING = {
  ground: [...shadow(3, 27, 14), ...shadow(20, 27, 9), ...layer(STASH, 20, 20)],
  open: layer(front(EYES_OPEN, false), SIT_X, SIT_Y),
  blink: layer(front(EYES_SHUT, false), SIT_X, SIT_Y),
  look: layer(front(EYES_LOOK, false), SIT_X, SIT_Y),
  puff: layer(front(EYES_OPEN, true), SIT_X, SIT_Y - 1),
  puffBlink: layer(front(EYES_SHUT, true), SIT_X, SIT_Y - 1),
  scrap: layer(SCRAP, 22, 16),
};
const RUNNING = {
  a: layer([...SIDE, FEET_A], 7, 14),
  b: layer([...SIDE, FEET_B], 7, 14),
  drop: [
    [23, 12, PALETTE.a],
    [22, 13, PALETTE.a],
    [23, 13, PALETTE.a],
  ] as Cell[],
};
const HOLDING = {
  ground: shadow(8, 29, 14),
  body: [
    ...layer([...HEAD, ...HAPPY_EYES, ...FACE, ...BODY_UP], 6, 14),
    ...layer(NOTE, 10, 5),
    ...layer(PAW, 8, 11),
    ...layer(PAW_RIGHT, 20, 11),
  ],
  sparks: [
    [2, 4],
    [25, 2],
    [26, 15],
  ].map(([x, y]) => layer(SPARK, x, y)),
};
const NAPPING = {
  body: [
    ...shadow(4, 28, 22),
    ...layer(WIDE_STASH, 6, 21),
    ...layer([...HEAD, ...EYES_SHUT, ...FACE, ...LOAF_BODY], 6, 9),
  ],
  z: layer(Z, 24, 8),
  z2: layer(Z, 25, 1),
};

// The wheel's rungs: 18 short lines between the inner and outer rim.
const RUNGS = Array.from({ length: 18 }, (_, i) => {
  const t = (i / 18) * Math.PI * 2;
  return {
    x1: (15 + Math.cos(t) * 11).toFixed(2),
    y1: (13 + Math.sin(t) * 11).toFixed(2),
    x2: (15 + Math.cos(t) * 13).toFixed(2),
    y2: (13 + Math.sin(t) * 13).toFixed(2),
  };
});

function Frame(props: { className: string; cells: readonly Cell[] }) {
  return (
    <g className={`mochi-fr ${props.className}`}>
      <Pixels cells={props.cells} />
    </g>
  );
}

function Sitting() {
  return (
    <>
      <Pixels cells={SITTING.ground} />
      <Frame className="mochi-static" cells={SITTING.open} />
      <Frame className="mochi-w-norm" cells={SITTING.open} />
      <Frame className="mochi-w-blink" cells={SITTING.blink} />
      <Frame className="mochi-w-look" cells={SITTING.look} />
      <Frame className="mochi-w-puff" cells={SITTING.puff} />
      <Frame className="mochi-w-puffblink" cells={SITTING.puffBlink} />
      <Frame className="mochi-w-scrap" cells={SITTING.scrap} />
    </>
  );
}

function Running() {
  return (
    <>
      <g className="mochi-wheel" fill="none" strokeWidth={1} strokeLinecap="square">
        <path d="M15 13 L9 28.5 M15 13 L21 28.5 M6 28.5 H24" />
        <g className="mochi-spin">
          <circle cx={15} cy={13} r={13} />
          <circle cx={15} cy={13} r={11} strokeWidth={0.6} />
          {RUNGS.map((rung, i) => (
            <line key={i} {...rung} />
          ))}
          <g strokeWidth={0.6}>
            {[0, 60, 120].map((deg) => (
              <line key={deg} x1={15} y1={2} x2={15} y2={24} transform={`rotate(${deg} 15 13)`} />
            ))}
          </g>
        </g>
      </g>
      <rect x={14} y={12} width={2} height={2} fill={PALETTE.c} />
      <g shapeRendering="crispEdges">
        <g className="mochi-trot">
          <Frame className="mochi-static" cells={RUNNING.a} />
          <Frame className="mochi-run-a" cells={RUNNING.a} />
          <Frame className="mochi-run-b" cells={RUNNING.b} />
        </g>
        <g className="mochi-drop">
          <Pixels cells={RUNNING.drop} />
        </g>
      </g>
    </>
  );
}

function Holding(props: { hop: boolean }) {
  return (
    <>
      <Pixels cells={HOLDING.ground} />
      <g className={props.hop ? "mochi-hop" : undefined}>
        <Pixels cells={HOLDING.body} />
      </g>
      {props.hop
        ? HOLDING.sparks.map((cells, i) => (
            <g key={i} className={`mochi-spark mochi-spark-${i + 1}`}>
              <Pixels cells={cells} />
            </g>
          ))
        : null}
    </>
  );
}

function Napping() {
  return (
    <>
      <Pixels cells={NAPPING.body} />
      <g className="mochi-zz">
        <Pixels cells={NAPPING.z} />
      </g>
      <g className="mochi-zz mochi-zz-2">
        <Pixels cells={NAPPING.z2} />
      </g>
    </>
  );
}

const POSES: Record<BuddyPose, (hop: boolean) => ReactNode> = {
  waiting: () => <Sitting />,
  running: () => <Running />,
  holding: (hop) => <Holding hop={hop} />,
  napping: () => <Napping />,
};

// `colour` is the course's colour; with several courses the accent is used.
export function Mochi(props: { pose: BuddyPose; hop?: boolean; colour?: string }) {
  const hop = props.pose === "holding" && props.hop === true;
  const style = props.colour ? ({ "--mochi-c": props.colour } as CSSProperties) : undefined;
  return (
    <span className="mochi" style={style} data-testid="ask-buddy" data-pose={props.pose} data-hop={hop ? "true" : undefined}>
      {/* The wheel stays a smooth vector so it really spins; only its hamster is crisp. */}
      <svg
        viewBox="0 0 30 30"
        aria-hidden="true"
        focusable="false"
        shapeRendering={props.pose === "running" ? undefined : "crispEdges"}
      >
        {POSES[props.pose](hop)}
      </svg>
    </span>
  );
}
