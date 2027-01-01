import { type ReactNode, useContext, useState } from "react";
import { trackEvent } from "../browser/analytics";
import { useCopy } from "../browser/useCopy";
import type { CodeToken } from "../content/types";
import { Icon, type IconName } from "./Icon";
import { PluginSlug } from "./PluginSlug";

/** The pieces of each line. A line keeps its newline, so the text stays whole. */
function linesOf(value: string, tokens: CodeToken[]): CodeLine[] {
  const lines: CodeLine[] = [[]];
  let at = 0;
  for (const [className, length] of tokens) {
    for (const text of value.slice(at, at + length).split(/(?<=\n)/)) {
      lines.at(-1)?.push({ className, text });
      if (text.endsWith("\n")) lines.push([]);
    }
    at += length;
  }
  return lines;
}
type CodeLine = { className: string; text: string }[];

interface ToolProps {
  icon: IconName;
  label: string;
  hint: string;
  onClick: () => void;
  pressed?: boolean;
  done?: boolean;
}

function Tool({ icon, label, hint, onClick, pressed, done = false }: ToolProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={hint}
      className="pointer-events-auto inline-flex size-7 items-center justify-center rounded-[8px] border border-border-subtle bg-card text-faint transition-colors hover:text-accent"
    >
      <Icon name={icon} strokeWidth={2} className={`size-3.5 ${done ? "text-status-green" : ""}`} />
    </button>
  );
}

/** A snippet with the colors and the controls of www.andrewconnell.com. */
export function CodeBlock({ language, value, tokens = [["", value.length]] }: { language: string; value: string; tokens?: CodeToken[] }) {
  const plugin = useContext(PluginSlug);
  const [linenos, setLinenos] = useState(true);
  const [wrap, setWrap] = useState(false);
  const { state, copy } = useCopy();
  const name = language || "text";
  const lines = linesOf(value, tokens);
  const on = (next: boolean) => (next ? "true" : "false");

  return (
    <div
      data-linenos={on(linenos)}
      data-wrap={on(wrap)}
      data-digits={String(lines.length).length}
      className="code-block relative overflow-hidden rounded-[14px] border border-border-subtle bg-card shadow-sm"
    >
      <div className="code-tools needs-js pointer-events-none absolute top-2.5 right-2.5 z-10 flex gap-1">
        <Tool
          icon={state === "copied" ? "check" : "copy"}
          done={state === "copied"}
          label="Copy code"
          hint="Copy this code to your clipboard."
          onClick={() => copy(value, () => trackEvent("code_block/copy", { plugin, language: name }))}
        />
        <Tool
          icon="line-numbers"
          label="Toggle line numbers"
          hint="Show or hide line numbers."
          pressed={linenos}
          onClick={() => {
            setLinenos(!linenos);
            trackEvent("code_block/toggle_linenos", { plugin, on: on(!linenos) });
          }}
        />
        <Tool
          icon="wrap"
          label="Toggle line wrap"
          hint="Wrap long lines so you don't have to scroll sideways."
          pressed={wrap}
          onClick={() => {
            setWrap(!wrap);
            trackEvent("code_block/toggle_wrap", { plugin, on: on(!wrap) });
          }}
        />
        <span className="sr-only" aria-live="polite">
          {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
        </span>
      </div>
      {/* scrolls by itself, so keyboard users must be able to reach it */}
      <pre tabIndex={0} role="group" aria-label={`${name} code`} className="themed-scrollbar overflow-x-auto font-mono text-sm leading-relaxed text-content">
        <code>
          {lines.map((line, i) => (
            <span key={i} className="line">
              {line.map(({ className, text }, j): ReactNode =>
                className ? (
                  <span key={j} className={className}>
                    {text}
                  </span>
                ) : (
                  text
                ),
              )}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
