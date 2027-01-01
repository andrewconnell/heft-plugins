import { trackEvent, type CopyEventName } from "../browser/analytics";
import { useCopy } from "../browser/useCopy";
import { Icon } from "./Icon";

interface CopyButtonProps {
  value: string;
  /** What is being copied, for screen readers: "Copy install command". */
  label: string;
  className?: string;
  /** Shows the label as text, and not only an icon. */
  showLabel?: boolean;
  /** What to count when the copy worked. */
  event?: { name: CopyEventName; plugin: string };
}

export function CopyButton({ value, label, className = "", showLabel = false, event }: CopyButtonProps) {
  const { state, copy } = useCopy();
  const done = state === "copied";
  const result = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "";
  return (
    <button
      type="button"
      onClick={() => copy(value, () => event && trackEvent(event.name, { plugin: event.plugin }))}
      className={`needs-js inline-flex shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-chip ${
        // wide enough for each text, so that the buttons beside it stay in place
        showLabel ? "min-h-10 min-w-52 gap-2 border border-border-strong bg-card px-4 text-sm font-medium text-content" : "size-9 text-muted hover:text-content"
      } ${className}`}
      aria-label={label}
      {...(showLabel ? {} : { title: label })}
    >
      <Icon name={done ? "check" : "copy"} className={`size-4.5 ${done ? "text-status-green" : ""}`} />
      {showLabel && <span aria-hidden="true">{result || label}</span>}
      {/* only the result, so that the label is not announced when it comes back */}
      <span className="sr-only" aria-live="polite">
        {result}
      </span>
    </button>
  );
}
