// @vitest-environment happy-dom
// Mochi, the Ask buddy (ask-buddy.md): its poses, its honest lines, the one
// hop per answer, and reduced motion. The Ask screen tests check where it
// appears; these check the buddy on its own.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buddyPose,
  forgetHops,
  LINE_MS,
  Mochi,
  STAY_LINE,
  STILL_GOING_MS,
  upcomingLine,
  useFirstShowing,
  useRotatingLine,
  waitingLines,
} from "../../src/ui/mochi.tsx";
import type { CourseItem, ItemClaim } from "../../src/ui/view.ts";

const TODAY = "2026-12-10";

function claim(value: string, quote: string): ItemClaim {
  return { subject: "x", value, quote, capturedAt: "2026-12-01T00:00:00Z", source: { documentId: "d1" } };
}

function item(key: string, dates: Array<[value: string, quote: string]>, exam = false): CourseItem {
  return { key, exam, places: [], dates: dates.map(([value, quote]) => ({ value, claims: [claim(value, quote)] })) };
}

// happy-dom has no matchMedia; each test says whether less motion is asked for.
function motion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  motion(false);
});

afterEach(() => {
  cleanup();
  forgetHops();
  vi.useRealTimers();
});

describe("Mochi's poses", () => {
  it("sits for the first 30 seconds, then runs in the wheel", () => {
    expect(buddyPose(0)).toBe("waiting");
    expect(buddyPose(STILL_GOING_MS - 1)).toBe("waiting");
    expect(buddyPose(STILL_GOING_MS)).toBe("running");
    expect(buddyPose(5 * 60_000)).toBe("running");
  });

  it("draws each pose as hidden art with a still frame for reduced motion", () => {
    for (const pose of ["waiting", "running", "holding", "napping"] as const) {
      const { unmount } = render(<Mochi pose={pose} colour="#2f8f83" />);
      const buddy = screen.getByTestId("ask-buddy");
      expect(buddy.getAttribute("data-pose")).toBe(pose);
      const svg = buddy.querySelector("svg");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 30 30");
      expect(buddy.getAttribute("style")).toContain("--mochi-c: #2f8f83");
      // The sitting and running poses swap frames; each has one still frame.
      if (pose === "waiting" || pose === "running") {
        expect(buddy.querySelectorAll(".mochi-static")).toHaveLength(1);
      }
      // Nothing in it is announced or focusable.
      expect(buddy.querySelector("[role]")).toBeNull();
      expect(buddy.textContent).toBe("");
      unmount();
    }
  });

  it("hops only when asked to, and only while holding the answer", () => {
    render(<Mochi pose="holding" hop />);
    expect(screen.getByTestId("ask-buddy").getAttribute("data-hop")).toBe("true");
    expect(screen.getByTestId("ask-buddy").querySelector(".mochi-hop")).not.toBeNull();
    cleanup();
    render(<Mochi pose="holding" hop={false} />);
    expect(screen.getByTestId("ask-buddy").getAttribute("data-hop")).toBeNull();
    expect(screen.getByTestId("ask-buddy").querySelector(".mochi-hop")).toBeNull();
    expect(screen.getByTestId("ask-buddy").querySelector(".mochi-spark")).toBeNull();
    cleanup();
    render(<Mochi pose="napping" hop />);
    expect(screen.getByTestId("ask-buddy").getAttribute("data-hop")).toBeNull();
  });
});

describe("The answer's hop", () => {
  function Probe(props: { id: string }) {
    const first = useFirstShowing(props.id);
    return <p data-testid="probe">{first ? "hop" : "still"}</p>;
  }

  it("plays the first time an answer is shown, and not after coming back to it", () => {
    const { unmount } = render(<Probe id="q1" />);
    expect(screen.getByTestId("probe").textContent).toBe("hop");
    unmount();
    render(<Probe id="q1" />);
    expect(screen.getByTestId("probe").textContent).toBe("still");
    cleanup();
    // A different answer hops again.
    render(<Probe id="q2" />);
    expect(screen.getByTestId("probe").textContent).toBe("hop");
  });

  it("is not used up by a re-render of the same showing", () => {
    const { rerender } = render(<Probe id="q3" />);
    rerender(<Probe id="q3" />);
    expect(screen.getByTestId("probe").textContent).toBe("hop");
  });
});

describe("The line under the waiting title", () => {
  it("is honest: no step is named or counted, and the date line comes only when there is one", () => {
    const sitting = waitingLines("waiting", "INFO 5940's files", null);
    expect(sitting).toEqual([
      "Mochi is rummaging through INFO 5940's files.",
      "It all runs on this laptop, so nothing leaves it.",
      STAY_LINE,
    ]);
    expect(waitingLines("waiting", "INFO 5940's files", "Meanwhile: Final exam is on Thu, Dec 17.")).toHaveLength(4);
    const long = waitingLines("running", "INFO 5940's files", "Meanwhile: Final exam is on Thu, Dec 17.");
    expect(long).toEqual(["Still going. Local models take their time.", "Cheeks full. Almost there, probably.", STAY_LINE]);
    for (const line of [...sitting, ...long]) {
      expect(line).not.toMatch(/\bstep\b|Searching|Reading|\d+ ?%|\d+ of \d+/i);
    }
  });

  it("names the nearest item still ahead, and never one whose files give different dates", () => {
    const items = [
      item("assignment-1", [["2026-12-01", "Assignment 1 due Dec 1"]]),
      item("assignment-2", [
        ["2026-12-12", "Assignment 2 due Dec 12"],
        ["2026-12-14", "Assignment 2 is now due Dec 14"],
      ]),
      item("final-project-video", [["2026-12-16", "The final project video is due Dec 16"]]),
      item("final-exam", [["2026-12-18", "Final exam Dec 18 in Barton Hall"]], true),
    ];
    const line = upcomingLine(items, TODAY);
    expect(line).toMatch(/^Meanwhile: Final project video is due /);
    expect(line).toContain("Dec 16");
    expect(line).not.toMatch(/Assignment 2/i);
  });

  it("says an exam is on its date, and says nothing when the files don't call an item due", () => {
    expect(upcomingLine([item("final-exam", [["2026-12-18", "Final exam Dec 18"]], true)], TODAY)).toMatch(
      /^Meanwhile: Final exam is on .*Dec 18/,
    );
    expect(upcomingLine([item("reading-3", [["2026-12-15", "Reading 3 Dec 15"]])], TODAY)).toBeNull();
    expect(upcomingLine([], TODAY)).toBeNull();
  });

  function Line(props: { lines: string[] }) {
    const line = useRotatingLine(props.lines);
    return <p data-testid="line" data-out={String(line.out)}>{line.text}</p>;
  }

  it("changes every 7 seconds, fading between sentences, and starts again with new lines", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Line lines={["one", "two", "three"]} />);
    expect(screen.getByTestId("line").textContent).toBe("one");
    act(() => vi.advanceTimersByTime(LINE_MS - 1));
    expect(screen.getByTestId("line").textContent).toBe("one");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("line").getAttribute("data-out")).toBe("true");
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByTestId("line").textContent).toBe("two");
    expect(screen.getByTestId("line").getAttribute("data-out")).toBe("false");
    act(() => vi.advanceTimersByTime(LINE_MS * 2));
    expect(screen.getByTestId("line").textContent).toBe("one");
    // The wait passed 30 s: the still-going lines start from their first.
    rerender(<Line lines={["long one", "long two"]} />);
    expect(screen.getByTestId("line").textContent).toBe("long one");
  });

  it("stays on the useful line when the system asks for less motion", () => {
    motion(true);
    vi.useFakeTimers();
    render(<Line lines={["one", "two", STAY_LINE]} />);
    expect(screen.getByTestId("line").textContent).toBe(STAY_LINE);
    act(() => vi.advanceTimersByTime(LINE_MS * 3));
    expect(screen.getByTestId("line").textContent).toBe(STAY_LINE);
  });
});
