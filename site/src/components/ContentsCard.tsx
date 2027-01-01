import { useContext, useState } from "react";
import { trackEvent } from "../browser/analytics";
import { isPlainClick } from "../browser/useContents";
import type { ContentsEntry } from "../content/contents";
import { Icon } from "./Icon";
import { PluginSlug } from "./PluginSlug";

const LIST = "page:contents";
const heading = "w-full items-center justify-between gap-3 px-4.5 py-4 text-xs font-extrabold tracking-wider text-content uppercase";

/** The contents list on a small screen: a card that opens. Without JavaScript it is open. */
export function ContentsCard({ entries, className = "" }: { entries: ContentsEntry[]; className?: string }) {
  const plugin = useContext(PluginSlug);
  const [open, setOpen] = useState(false);
  const links = entries.flatMap(({ id, title, children }) => [{ id, title, indent: "pl-4.5" }, ...children.map((child) => ({ ...child, indent: "pl-9" }))]);
  return (
    <nav aria-label="Table of contents" className={`overflow-hidden rounded-[14px] border border-border-subtle bg-card shadow-sm ${className}`}>
      <button type="button" aria-expanded={open} aria-controls={LIST} onClick={() => setOpen(!open)} className={`needs-js flex focus-visible:-outline-offset-2 ${heading}`}>
        Table of Contents
        <Icon name="chevron-down" strokeWidth={2.2} className={`size-4.5 text-accent transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <p className={`without-js flex ${heading}`}>Table of Contents</p>
      <div id={LIST} data-open={open} className="contents-card">
        <div>
          {links.map(({ id, title, indent }) => (
            <a
              key={id}
              href={`#${id}`}
              onClick={(event) => {
                if (!isPlainClick(event)) return;
                setOpen(false);
                trackEvent("toc/nav_click", { plugin, headingId: id });
              }}
              className={`block border-t border-border-subtle py-3 pr-4.5 text-sm/5 font-medium text-muted transition-colors hover:text-accent focus-visible:-outline-offset-2 ${indent}`}
            >
              <span className="line-clamp-3">{title}</span>
            </a>
          ))}
        </div>
      </div>
    </nav>
  );
}
