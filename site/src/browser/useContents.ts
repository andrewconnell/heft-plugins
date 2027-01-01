import { type RefObject, useEffect, useEffectEvent } from "react";
import { activeIndexFor, buildRailPath, dashForRange, interpolateSegment, openGroupFor, RAIL_EASE, type RailPath, type RailRow, readingProgress } from "./tocRail";

interface Range {
  start: number;
  end: number;
}

/** How long a group folds and the marker moves. The CSS has the same time. */
const GLIDE_MS = 300;
/** One frame more, so that the last one sees the settled rows. */
const FRAME_MS = 16;
/** A click's scroll has ended after this long without a scroll event. Safari has no `scrollend`. */
const SCROLL_QUIET_MS = 1000;
/** How far below the place where a link puts its heading the line is. */
const LINE_OFFSET = 34;

/**
 * The current heading is the last one above this line. It follows
 * `scroll-padding-top`, which grows with the browser's font size.
 */
const scrollLine = (): number => (Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 96) + LINE_OFFSET;

/** False for a click that opens a new tab or window. */
export const isPlainClick = (event: Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): boolean => event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

/**
 * Makes the links of a contents list follow the reader: marks the current
 * heading, opens its group, moves the marker along the rail and fills the
 * progress bar. Ported from www.andrewconnell.com (Toc.tsx in its repo).
 *
 * It sets attributes and styles on elements that React rendered, so the
 * component must not render again. Without it, the links still work.
 *
 * While a group folds, the rail changes shape in every frame. A CSS
 * transition of the marker would start again each time, so until the rail
 * settles this moves the marker itself, with the same curve.
 */
export function useContents(ref: RefObject<HTMLElement | null>, onNavigate: (id: string) => void): void {
  const navigated = useEffectEvent(onNavigate);

  useEffect(() => {
    const root = ref.current;
    const pane = root?.querySelector<HTMLElement>("[data-toc]");
    const nav = pane?.querySelector("nav");
    const marker = nav?.querySelector<SVGPathElement>("[data-toc-rail-active]");
    const article = document.querySelector("article");
    const progress = root?.querySelector<HTMLElement>("[data-toc-progress]");
    if (!root || !pane || !nav || !marker || !article || !progress) return;

    const abort = new AbortController();
    const { signal } = abort;
    const links = [...nav.querySelectorAll<HTMLAnchorElement>("a")];
    // not `hash`, which encodes letters that are not English
    const idOf = (link: HTMLAnchorElement): string => link.getAttribute("href")?.slice(1) ?? "";
    const groups = [...nav.querySelectorAll<HTMLElement>("[data-toc-group]")];
    const groupOf = new Map(links.map((link) => [idOf(link), link.dataset.tocParent ?? idOf(link)]));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    let rail: RailPath = { d: "", total: 0, segments: [] };
    let activeId: string | null = null;
    let openGroup: string | null | undefined;
    /** Where the marker is, on the rail as it was then. */
    let drawn: Range | null = null;
    let glide: { started: number; from: Range | null; fromId: string | null } | null = null;
    let glideFrame = 0;

    const measure = (): void => {
      const origin = nav.getBoundingClientRect().top;
      const rows = [...nav.querySelectorAll<HTMLElement>("li")].map((item): RailRow => {
        const box = item.getBoundingClientRect();
        const place = { top: box.top - origin, bottom: box.bottom - origin };
        const link = item.querySelector("a");
        return link ? { kind: "link", lane: link.dataset.tocParent ? 1 : 0, id: idOf(link), ...place } : { kind: "bend", ...place };
      });
      rail = buildRailPath(rows);
      marker.setAttribute("d", rail.d);
    };

    const segmentOf = (id: string | null): Range | null => rail.segments.find((segment) => segment.id === id) ?? null;

    const paint = (range: Range | null): void => {
      marker.style.opacity = range ? "1" : "0";
      if (range) Object.assign(marker.style, dashForRange(range, rail.total));
      drawn = range;
    };

    /** The list scrolls by itself when it is taller than the window. */
    const keepActiveInView = (): void => {
      const link = links.find((candidate) => idOf(candidate) === activeId);
      if (!link) return;
      const frame = pane.getBoundingClientRect();
      const box = link.getBoundingClientRect();
      if (box.top < frame.top + 24) pane.scrollTop -= frame.top + 24 - box.top;
      else if (box.bottom > frame.bottom - 24) pane.scrollTop += box.bottom - frame.bottom + 24;
    };

    const settle = (): void => {
      paint(segmentOf(activeId));
      keepActiveInView();
    };

    const glideStep = (): void => {
      glideFrame = 0;
      if (!glide) return;
      measure();
      const elapsed = Date.now() - glide.started;
      if (elapsed >= GLIDE_MS + FRAME_MS) {
        glide = null;
        marker.style.transition = "";
        settle();
        return;
      }
      if (glide.fromId) glide.from = segmentOf(glide.fromId) ?? glide.from;
      const to = segmentOf(activeId);
      // in the first frames an opening row is too short to be on the rail
      paint(to ? interpolateSegment(glide.from ?? to, to, RAIL_EASE(Math.min(1, elapsed / GLIDE_MS))) : (drawn ?? glide.from));
      glideFrame = requestAnimationFrame(glideStep);
    };

    /** The rail is about to change shape: moves the marker from `fromId`, or from where it is. */
    const startGlide = (fromId: string | null): void => {
      if (!glide && reducedMotion.matches) {
        measure();
        settle();
        return;
      }
      glide = glide ? { started: Date.now(), from: drawn ?? glide.from, fromId: null } : { started: Date.now(), from: drawn, fromId };
      marker.style.transition = "none";
      glideFrame ||= requestAnimationFrame(glideStep);
    };

    /** True when another group opened. */
    const open = (group: string | null, atOnce: boolean): boolean => {
      if (group === openGroup) return false;
      openGroup = group;
      for (const row of groups) {
        if (atOnce) row.style.transition = "none";
        row.toggleAttribute("data-open", row.dataset.tocGroup === group);
      }
      if (atOnce) {
        // the browser must see the new height before the transition is back
        void pane.offsetHeight;
        for (const row of groups) row.style.transition = "";
      }
      return true;
    };

    const setActive = (id: string | null, first = false): void => {
      for (const link of links) {
        if (idOf(link) === id) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      }
      const previous = activeId;
      activeId = id;
      const changed = open(openGroupFor(id, groupOf), first);
      if (first) {
        measure();
        settle();
      } else if (changed || glide) startGlide(previous);
      else settle();
    };

    const headingTop = (id: string): number => document.getElementById(id)?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
    const currentId = (): string | null => {
      const line = scrollLine();
      // the last headings cannot reach the line, because the page ends first
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        const target = links.find((candidate) => candidate.hash === window.location.hash);
        const top = target ? headingTop(idOf(target)) : 0;
        if (target && top > line && top < window.innerHeight) return idOf(target);
      }
      const link = links[activeIndexFor(links.map((candidate) => headingTop(idOf(candidate))), line)];
      return link ? idOf(link) : null;
    };
    const sync = (): void => {
      const id = currentId();
      if (id !== activeId) setActive(id);
    };

    const fill = progress.querySelector<HTMLElement>("[data-toc-progress-fill]");
    const percent = progress.querySelector<HTMLElement>("[data-toc-progress-pct]");
    const updateProgress = (): void => {
      const value = readingProgress(article.getBoundingClientRect(), window.innerHeight, scrollLine());
      if (fill) fill.style.width = `${value}%`;
      if (percent) percent.textContent = `${value}%`;
      progress.setAttribute("aria-valuenow", String(value));
    };

    // A click marks its entry at once. Its scroll passes other headings,
    // which must not take the mark, so until it ends nothing else does.
    let clickTimer: number | undefined;
    const endClickScroll = (): void => {
      if (clickTimer === undefined) return;
      window.clearTimeout(clickTimer);
      clickTimer = undefined;
      sync();
    };
    const waitForQuiet = (): void => {
      window.clearTimeout(clickTimer);
      clickTimer = window.setTimeout(endClickScroll, SCROLL_QUIET_MS);
    };
    for (const link of links) {
      link.addEventListener(
        "click",
        (event) => {
          // the browser itself goes to the heading, and sets the address
          if (!isPlainClick(event)) return;
          waitForQuiet();
          setActive(idOf(link));
          navigated(idOf(link));
        },
        { signal },
      );
    }

    let scrollFrame = 0;
    const onScroll = (): void => {
      if (clickTimer !== undefined) waitForQuiet();
      scrollFrame ||= requestAnimationFrame(() => {
        scrollFrame = 0;
        if (clickTimer === undefined) sync();
        updateProgress();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", endClickScroll);
    // Back can change the address without a scroll
    const onHashChange = (): void => {
      if (clickTimer === undefined) sync();
    };
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("resize", updateProgress);

    // a glide measures in every frame by itself
    const remeasure = (): void => {
      if (glide || signal.aborted) return;
      measure();
      settle();
    };
    const railSize = new ResizeObserver(remeasure);
    railSize.observe(nav);
    const articleSize = new ResizeObserver(updateProgress);
    articleSize.observe(article);
    void document.fonts?.ready.then(remeasure);

    setActive(currentId(), true);
    updateProgress();

    return () => {
      abort.abort();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", endClickScroll);
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("resize", updateProgress);
      railSize.disconnect();
      articleSize.disconnect();
      window.clearTimeout(clickTimer);
      cancelAnimationFrame(scrollFrame);
      cancelAnimationFrame(glideFrame);
      marker.style.transition = "";
    };
  }, [ref]);
}
