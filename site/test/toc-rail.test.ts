// Ported from www.andrewconnell.com, with src/browser/tocRail.ts.
import { describe, expect, test } from "vitest";
import {
  activeIndexFor,
  buildRailPath,
  dashForRange,
  interpolateSegment,
  LANE_X,
  openGroupFor,
  RAIL_EASE,
  readingProgress,
} from "../src/browser/tocRail.ts";
import type { RailRow } from "../src/browser/tocRail.ts";

const link = (lane: 0 | 1, top: number, bottom: number, id: string): RailRow => ({
  kind: "link",
  lane,
  top,
  bottom,
  id,
});
const bend = (top: number, bottom: number): RailRow => ({ kind: "bend", top, bottom });

describe("buildRailPath", () => {
  test("an empty rail produces an empty path", () => {
    const rail = buildRailPath([]);
    expect(rail.d).toBe("");
    expect(rail.total).toBe(0);
    expect(rail.segments).toEqual([]);
  });

  test("a single H2 is one vertical run whose length is its height", () => {
    const rail = buildRailPath([link(0, 0, 30, "a")]);
    expect(rail.d).toBe("M 1 0 L 1 30");
    expect(rail.total).toBe(30);
    expect(rail.segments).toEqual([{ id: "a", start: 0, end: 30 }]);
  });

  test("consecutive same-lane links share one lane and stack their lengths", () => {
    const rail = buildRailPath([link(0, 0, 30, "a"), link(0, 30, 50, "b")]);
    expect(rail.d).toBe("M 1 0 L 1 30 L 1 50");
    expect(rail.total).toBe(50);
    expect(rail.segments).toEqual([
      { id: "a", start: 0, end: 30 },
      { id: "b", start: 30, end: 50 },
    ]);
  });

  test("an H2 -> H3 bend curves from the H2 lane to the H3 lane", () => {
    const rail = buildRailPath([link(0, 0, 30, "a"), bend(30, 38), link(1, 38, 60, "b")]);
    expect(rail.d).toContain(`C ${LANE_X[0]} 34, ${LANE_X[1]} 34, ${LANE_X[1]} 38`);
    // The H3 segment starts after the curve, so it cannot start at 30.
    expect(rail.segments[1].start).toBeGreaterThan(30);
    expect(rail.segments[1].end - rail.segments[1].start).toBe(22);
  });

  test("an H3 -> H2 bend curves back out to the H2 lane", () => {
    const rail = buildRailPath([link(1, 0, 22, "b"), bend(22, 30), link(0, 30, 60, "c")]);
    expect(rail.d).toContain(`C ${LANE_X[1]} 26, ${LANE_X[0]} 26, ${LANE_X[0]} 30`);
  });

  test("a bend contributes more length than its vertical drop", () => {
    // A 16px lateral move across an 8px drop is longer than 8px; if this ever
    // returns exactly 8 the curve is being measured as a straight line and the
    // marker will drift out of sync with the text as it crosses the bend.
    const straight = buildRailPath([link(0, 0, 30, "a"), link(0, 30, 38, "x"), link(0, 38, 46, "y")])
      .total;
    const curved = buildRailPath([link(0, 0, 30, "a"), bend(30, 38), link(1, 38, 46, "b")]).total;
    expect(curved).toBeGreaterThan(straight);
  });

  test("a leading bend with no preceding link does not throw", () => {
    expect(() => buildRailPath([bend(0, 8), link(1, 8, 30, "a")])).not.toThrow();
  });

  test("a trailing bend with no following link does not throw", () => {
    expect(() => buildRailPath([link(0, 0, 30, "a"), bend(30, 38)])).not.toThrow();
  });
});

describe("buildRailPath zero-height rows", () => {
  test("zero-height rows are skipped", () => {
    const rail = buildRailPath([
      link(0, 0, 30, "a"),
      bend(30, 30),
      link(1, 30, 30, "b"),
      bend(30, 30),
      link(0, 30, 50, "c"),
    ]);
    expect(rail.d).toBe("M 1 0 L 1 30 L 1 50");
    expect(rail.total).toBe(50);
    expect(rail.segments).toEqual([
      { id: "a", start: 0, end: 30 },
      { id: "c", start: 30, end: 50 },
    ]);
  });
});

describe("openGroupFor", () => {
  const groupOf = new Map([
    ["h2", "h2"],
    ["h3", "h2"],
  ]);

  test("an H2 id returns itself", () => {
    expect(openGroupFor("h2", groupOf)).toBe("h2");
  });

  test("an H3 id returns its parent H2", () => {
    expect(openGroupFor("h3", groupOf)).toBe("h2");
  });

  test("null and unknown ids return null", () => {
    expect(openGroupFor(null, groupOf)).toBeNull();
    expect(openGroupFor("comments", groupOf)).toBeNull();
  });
});

describe("readingProgress", () => {
  test("is 0 while the body top is at or below the line", () => {
    expect(readingProgress({ top: 130, bottom: 3130 }, 900, 130)).toBe(0);
  });

  test("interpolates linearly mid-body", () => {
    expect(readingProgress({ top: -1000, bottom: 2000 }, 900, 130)).toBe(
      Math.round((1130 / 2230) * 100)
    );
  });

  test("is 100 once the body bottom is within the viewport", () => {
    expect(readingProgress({ top: -3000, bottom: 800 }, 900, 130)).toBe(100);
  });

  test("a body shorter than the viewport jumps 0 to 100", () => {
    expect(readingProgress({ top: 200, bottom: 600 }, 900, 130)).toBe(0);
    expect(readingProgress({ top: 100, bottom: 500 }, 900, 130)).toBe(100);
  });

  test("never returns NaN for a zero-height body", () => {
    expect(Number.isNaN(readingProgress({ top: 50, bottom: 50 }, 900, 130))).toBe(false);
  });
});

describe("RAIL_EASE", () => {
  test("fixes the endpoints", () => {
    expect(RAIL_EASE(0)).toBe(0);
    expect(RAIL_EASE(1)).toBe(1);
  });

  test("matches a brute-force sample of the bezier at x = 0.5", () => {
    const at = (t: number, b: number, c: number): number => {
      const m = 1 - t;
      return 3 * m * m * t * b + 3 * m * t * t * c + t * t * t;
    };
    let bestY = 0;
    let bestDx = Infinity;
    for (let i = 0; i <= 10000; i++) {
      const t = i / 10000;
      const dx = Math.abs(at(t, 0.32, 0) - 0.5);
      if (dx < bestDx) {
        bestDx = dx;
        bestY = at(t, 0.72, 1);
      }
    }
    expect(Math.abs(RAIL_EASE(0.5) - bestY)).toBeLessThan(0.01);
  });

  test("is monotonic", () => {
    const ys = Array.from({ length: 11 }, (_, i) => RAIL_EASE(i / 10));
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1]);
    }
  });
});

describe("interpolateSegment", () => {
  const from = { start: 0, end: 30 };
  const to = { start: 40, end: 100 };

  test("p=0 gives from and p=1 gives to", () => {
    expect(interpolateSegment(from, to, 0)).toEqual(from);
    expect(interpolateSegment(from, to, 1)).toEqual(to);
  });

  test("p=0.5 gives the midpoints", () => {
    expect(interpolateSegment(from, to, 0.5)).toEqual({ start: 20, end: 65 });
  });
});

describe("activeIndexFor", () => {
  test("returns -1 when there are no headings", () => {
    expect(activeIndexFor([], 130)).toBe(-1);
  });

  test("returns the first entry before any heading has crossed the line", () => {
    expect(activeIndexFor([400, 800], 130)).toBe(0);
  });

  test("returns the LAST heading at or above the line", () => {
    expect(activeIndexFor([0, 60, 400], 130)).toBe(1);
  });

  test("treats a heading exactly on the line as crossed", () => {
    expect(activeIndexFor([0, 130, 400], 130)).toBe(1);
  });
});

describe("dashForRange", () => {
  test("paints exactly the range and offsets to its start", () => {
    const dash = dashForRange({ start: 30, end: 52 }, 200);
    expect(dash.strokeDasharray).toBe("22px, 210px");
    expect(dash.strokeDashoffset).toBe("-30px");
  });
});
