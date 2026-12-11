// Line icons for the library page. All are decorative: the text next to each
// one always says what it means (screen rule 2: never colour or icon alone).
import type { ReactNode } from "react";

type IconProps = { className?: string; size?: number };

function Svg(props: IconProps & { viewBox: string; children: ReactNode }) {
  const size = props.size ?? 20;
  return (
    <svg
      className={props.className}
      viewBox={props.viewBox}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      {props.children}
    </svg>
  );
}

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function ImportIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <path d="M10 3v10m-4-4 4 4 4-4M4 15v2h12v-2" {...line} />
    </Svg>
  );
}

export function InboxIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <path d="M3 11l2.5-6.5h9L17 11v5H3zM3 11h4l1 2h4l1-2h4" {...line} />
    </Svg>
  );
}

export function CoursesIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <path
        d="M10 5.5C8 4 5.5 3.6 3 4.4v11c2.5-.8 5-.4 7 1.1 2-1.5 4.5-1.9 7-1.1v-11c-2.5-.8-5-.4-7 1.1zM10 5.5v11"
        {...line}
      />
    </Svg>
  );
}

export function AskIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <path d="M4 4.5h12v8.5H9l-3.5 3v-3H4z" {...line} />
    </Svg>
  );
}

export function ThemeIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <circle cx="10" cy="10" r="6.5" {...line} />
      <path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
    </Svg>
  );
}

// A flag: something to hand in.
export function DeadlineIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <path d="M5 17V3.5M5 4h9l-2 3.25L14 10.5H5" {...line} strokeWidth={1.7} />
    </Svg>
  );
}

// A calendar page: an exam on a day.
export function ExamIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <rect x="3.5" y="4.5" width="13" height="12" rx="2" {...line} strokeWidth={1.7} />
      <path d="M3.5 8.5h13M7 3v3M13 3v3" {...line} strokeWidth={1.7} />
    </Svg>
  );
}

// Points right: the row opens a page.
export function ChevronRight() {
  return (
    <Svg viewBox="0 0 16 16" size={16} className="chev">
      <path d="M6 4l4 4-4 4" {...line} strokeWidth={1.75} />
    </Svg>
  );
}

export function SearchIcon() {
  return (
    <Svg viewBox="0 0 16 16" size={16}>
      <circle cx="7" cy="7" r="4.75" {...line} strokeWidth={1.75} />
      <path d="M10.5 10.5L14 14" {...line} strokeWidth={1.75} />
    </Svg>
  );
}

// ---- Ask (Step 10, rule 23) ---------------------------------------------------

// An arrow up: send the question.
export function SendIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" {...line} />
    </Svg>
  );
}

export function ClockIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <circle cx="10" cy="10" r="7" {...line} />
      <path d="M10 6v4l2.5 1.5" {...line} />
    </Svg>
  );
}

// A page: a saved file.
export function FileIcon(props: { size?: number }) {
  return (
    <Svg viewBox="0 0 20 20" size={props.size}>
      <path d="M5.5 2.5h6l3 3v12h-9zM11.5 2.5v3h3M8 10h4.5M8 13h4.5" {...line} />
    </Svg>
  );
}

// A globe: a saved web page.
export function GlobeIcon() {
  return (
    <Svg viewBox="0 0 20 20">
      <circle cx="10" cy="10" r="7" {...line} />
      <path d="M3 10h14M10 3c2 2 3 4.5 3 7s-1 5-3 7c-2-2-3-4.5-3-7s1-5 3-7z" {...line} />
    </Svg>
  );
}

// A laptop: written by the model on this computer.
export function LaptopIcon() {
  return (
    <Svg viewBox="0 0 16 16" size={16}>
      <path d="M3.5 4h9v6h-9zM2 12.5h12" {...line} />
    </Svg>
  );
}

// A lock: nothing about Ask leaves the laptop or is saved.
export function LockIcon() {
  return (
    <Svg viewBox="0 0 16 16" size={16}>
      <path d="M4.5 7.5h7v6h-7zM6 7.5v-2a2 2 0 0 1 4 0v2" {...line} />
    </Svg>
  );
}

export function ArrowRightIcon() {
  return (
    <Svg viewBox="0 0 16 16" size={16}>
      <path d="M3.5 8h9M9 4.5 12.5 8 9 11.5" {...line} />
    </Svg>
  );
}

export function ChevronDownIcon() {
  return (
    <Svg viewBox="0 0 16 16" size={16}>
      <path d="M4 6l4 4 4-4" {...line} strokeWidth={1.75} />
    </Svg>
  );
}
