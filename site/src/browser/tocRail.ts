/**
 * Pure geometry for the contents list's rail: no DOM, no browser APIs.
 * Ported from www.andrewconnell.com (tocRail.ts in its repo).
 *
 * The rail is one continuous path: a vertical run per link at its own indent
 * lane, joined by cubic bends wherever consecutive entries change lane. The
 * accent marker is a slice of that path revealed with stroke-dasharray, so
 * every consumer needs each link's arc-length range along it.
 *
 * Arc length is computed analytically here rather than by asking the browser
 * (`SVGPathElement.getTotalLength()`), for two reasons: jsdom does not
 * implement it, and a pure function is testable without a layout engine.
 */

/** Lane x-coordinates. H2 sits at 1 (centres a 2px stroke); H3 is 16px in. */
export const LANE_X = [1, 17] as const;

/** Rows shorter than this (px) are treated as not rendered. */
const MIN_ROW_HEIGHT = 0.5;

/** Chord count used to flatten a bend curve. 16 is well inside float noise. */
const FLATTEN_STEPS = 16;

export type RailRow =
  | { kind: "link"; lane: 0 | 1; top: number; bottom: number; id: string }
  | { kind: "bend"; top: number; bottom: number };

export interface RailSegment {
  id: string;
  /** Arc length from the start of the path to where this link's run begins. */
  start: number;
  end: number;
}

export interface RailPath {
  d: string;
  total: number;
  segments: RailSegment[];
}

/** Length of a cubic bézier, approximated by summing flattened chords. */
function cubicLength(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number
): number {
  const at = (t: number, a: number, b: number, c: number, d: number): number => {
    const m = 1 - t;
    return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
  };
  let length = 0;
  let px = x0;
  let py = y0;
  for (let i = 1; i <= FLATTEN_STEPS; i++) {
    const t = i / FLATTEN_STEPS;
    const cx = at(t, x0, x1, x2, x3);
    const cy = at(t, y0, y1, y2, y3);
    length += Math.hypot(cx - px, cy - py);
    px = cx;
    py = cy;
  }
  return length;
}

/**
 * Trace the rail. Returns the `d` attribute, the total arc length, and the
 * arc-length range of each link so the marker can be positioned.
 */
export function buildRailPath(allRows: readonly RailRow[]): RailPath {
  // Folded (display: none) entries measure zero tall; drop them so they
  // add no segment, no bend and no stray path command.
  const rows = allRows.filter((row) => row.bottom - row.top >= MIN_ROW_HEIGHT);
  const segments: RailSegment[] = [];
  const parts: string[] = [];
  let total = 0;
  let prevX: number | null = null;

  rows.forEach((row, index) => {
    if (row.kind === "link") {
      const x = LANE_X[row.lane];
      if (prevX === null) {
        parts.push(`M ${x} ${row.top}`);
      }
      parts.push(`L ${x} ${row.bottom}`);
      const length = Math.abs(row.bottom - row.top);
      segments.push({ id: row.id, start: total, end: total + length });
      total += length;
      prevX = x;
      return;
    }

    // Bend row: curve from the previous lane to the next link's lane across
    // this row's height. A bend with no neighbour on one side keeps the lane
    // it has, which degenerates to a straight line rather than throwing.
    let nextX: number | null = null;
    for (let i = index + 1; i < rows.length; i++) {
      const candidate = rows[i];
      if (candidate.kind === "link") {
        nextX = LANE_X[candidate.lane];
        break;
      }
    }
    const fromX = prevX ?? nextX ?? LANE_X[0];
    const toX = nextX ?? fromX;
    if (prevX === null) {
      parts.push(`M ${fromX} ${row.top}`);
    }
    const mid = row.top + (row.bottom - row.top) / 2;
    parts.push(`C ${fromX} ${mid}, ${toX} ${mid}, ${toX} ${row.bottom}`);
    total += cubicLength(fromX, row.top, fromX, mid, toX, mid, toX, row.bottom);
    prevX = toX;
  });

  return { d: parts.join(" "), total, segments };
}

/**
 * Index of the active heading: the last one whose top is at or above `line`.
 * Before any heading has crossed it, the first entry is active. Returns -1
 * only when there are no headings at all.
 */
export function activeIndexFor(tops: readonly number[], line: number): number {
  if (tops.length === 0) {
    return -1;
  }
  let best = 0;
  for (let i = 0; i < tops.length; i++) {
    if (tops[i] <= line) {
      best = i;
    }
  }
  return best;
}

/** Dash values that paint exactly the arc-length `range` and nothing else. */
export function dashForRange(
  range: { start: number; end: number },
  total: number
): { strokeDasharray: string; strokeDashoffset: string } {
  return {
    strokeDasharray: `${range.end - range.start}px, ${total + 10}px`,
    strokeDashoffset: `${-range.start}px`,
  };
}

/**
 * The H2 group to hold open for the active link. `groupOf` maps an H3 link
 * id to its parent H2 id, and an H2 link id to itself. Null when nothing is
 * active or the id is not a heading link (utility links are not in the map).
 */
export function openGroupFor(
  activeId: string | null,
  groupOf: ReadonlyMap<string, string>
): string | null {
  if (activeId === null) {
    return null;
  }
  return groupOf.get(activeId) ?? null;
}

/**
 * Reading progress as an integer 0-100. 0 until the body top reaches `line`;
 * 100 once the body bottom is inside the viewport; linear between. A body
 * shorter than the viewport jumps straight from 0 to 100.
 */
export function readingProgress(
  body: { top: number; bottom: number },
  viewportHeight: number,
  line: number
): number {
  if (body.top >= line) {
    return 0;
  }
  if (body.bottom <= viewportHeight) {
    return 100;
  }
  const span = body.bottom - body.top - (viewportHeight - line);
  if (span <= 0) {
    return 100;
  }
  const ratio = (line - body.top) / span;
  return Math.round(Math.min(1, Math.max(0, ratio)) * 100);
}

// cubic-bezier(0.32, 0.72, 0, 1): the rail's shared motion curve.
const EASE_X1 = 0.32;
const EASE_Y1 = 0.72;
const EASE_X2 = 0;
const EASE_Y2 = 1;

function bezier(t: number, p1: number, p2: number): number {
  const m = 1 - t;
  return 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t;
}

function bezierSlope(t: number, p1: number, p2: number): number {
  const m = 1 - t;
  return 3 * m * m * p1 + 6 * m * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

/** `cubic-bezier(0.32, 0.72, 0, 1)` solved for y at x in [0, 1]. */
export const RAIL_EASE = (x: number): number => {
  if (x <= 0) {
    return 0;
  }
  if (x >= 1) {
    return 1;
  }
  // Newton iteration on x(t) = x, bisection if the slope flattens out.
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = bezier(t, EASE_X1, EASE_X2) - x;
    if (Math.abs(err) < 1e-6) {
      return bezier(t, EASE_Y1, EASE_Y2);
    }
    const slope = bezierSlope(t, EASE_X1, EASE_X2);
    if (Math.abs(slope) < 1e-6) {
      break;
    }
    t -= err / slope;
  }
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 40; i++) {
    const v = bezier(t, EASE_X1, EASE_X2);
    if (Math.abs(v - x) < 1e-6) {
      break;
    }
    if (v < x) {
      lo = t;
    } else {
      hi = t;
    }
    t = (lo + hi) / 2;
  }
  return bezier(t, EASE_Y1, EASE_Y2);
};

/** Linear blend of both ends of a range at (already eased) progress `p`. */
export function interpolateSegment(
  from: { start: number; end: number },
  to: { start: number; end: number },
  p: number
): { start: number; end: number } {
  return {
    start: from.start + (to.start - from.start) * p,
    end: from.end + (to.end - from.end) * p,
  };
}
