import { Fragment, useContext, useRef } from "react";
import { trackEvent } from "../browser/analytics";
import { useContents } from "../browser/useContents";
import type { ContentsEntry } from "../content/contents";
import { PluginSlug } from "./PluginSlug";

const link =
  "block border-l-2 border-border-subtle py-1.5 pl-4 text-[13px]/[1.375] text-muted transition-colors hover:border-border-strong hover:text-content focus-visible:-outline-offset-2 aria-[current]:font-medium aria-[current]:text-content";

/** A short row where the rail moves between the two levels. */
function Bend({ to, group, open }: { to: "in" | "out"; group: string; open: boolean }) {
  return (
    <li aria-hidden="true" data-toc-group={group} data-open={open ? "" : undefined}>
      <div>
        <svg viewBox="0 0 18 8" preserveAspectRatio="none" fill="none" strokeWidth="2" className="block h-2 w-[18px] overflow-visible stroke-border-subtle">
          <path d={to === "in" ? "M 1 0 C 1 4, 17 4, 17 8" : "M 17 0 C 17 4, 1 4, 1 8"} />
        </svg>
      </div>
    </li>
  );
}

/**
 * The contents list of www.andrewconnell.com, with its reading progress.
 * The links are plain HTML. useContents changes their elements, so this
 * must not have state that renders it again.
 */
export function Contents({ entries, className = "" }: { entries: ContentsEntry[]; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const plugin = useContext(PluginSlug);
  useContents(ref, (headingId) => trackEvent("toc/nav_click", { plugin, headingId }));

  return (
    <div ref={ref} className={`flex flex-col ${className}`}>
      <div data-toc="" className="themed-scrollbar min-h-0 overflow-y-auto">
        <nav aria-label="Table of contents" className="relative">
          <p className="flex items-center py-2.5 text-content">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3">
              <path d="M2.44434 12.6665H13.5554M2.44434 3.3335H13.5554M2.44434 8H7.33323" />
            </svg>
            <span className="ml-2 text-[13px] font-semibold tracking-[0.08em] whitespace-nowrap uppercase">Contents</span>
          </p>
          <svg aria-hidden="true" fill="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            <path
              data-toc-rail-active=""
              strokeWidth="2"
              strokeLinecap="round"
              className="stroke-accent opacity-0 transition-opacity duration-300 motion-safe:transition-[stroke-dasharray,stroke-dashoffset,opacity] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]"
            />
          </svg>
          <ul className="flex flex-col">
            {entries.map(({ id, title, children }, i) => {
              // the page opens with this group, so nothing moves when the script starts
              const open = i === 0;
              return (
                <Fragment key={id}>
                  <li>
                    <a href={`#${id}`} title={title} className={link}>
                      <span className="line-clamp-3">{title}</span>
                    </a>
                  </li>
                  {children.length > 0 && <Bend to="in" group={id} open={open} />}
                  {children.map((child) => (
                    <li key={child.id} data-toc-group={id} data-open={open ? "" : undefined}>
                      <div>
                        <a href={`#${child.id}`} title={child.title} data-toc-parent={id} className={`ml-4 ${link}`}>
                          <span className="line-clamp-3">{child.title}</span>
                        </a>
                      </div>
                    </li>
                  ))}
                  {children.length > 0 && i < entries.length - 1 && <Bend to="out" group={id} open={open} />}
                </Fragment>
              );
            })}
          </ul>
        </nav>
      </div>
      <div data-toc-progress="" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} className="needs-js mt-3 flex shrink-0 items-center gap-2.5">
        <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-border-strong">
          <div data-toc-progress-fill="" className="h-full w-0 rounded-full bg-accent" />
        </div>
        <span data-toc-progress-pct="" className="w-8 shrink-0 text-right text-xs/4 font-medium text-faint tabular-nums">
          0%
        </span>
      </div>
    </div>
  );
}
