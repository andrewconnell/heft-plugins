import { CopyButton } from "./CopyButton";

export function CodeBlock({ language, value }: { language: string; value: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border-subtle bg-card">
      <div className="flex items-center justify-between border-b border-border-subtle py-1 pr-1 pl-4">
        <span className="font-mono text-xs text-muted">{language || "text"}</span>
        <CopyButton value={value} label={`Copy ${language || "text"} snippet`} />
      </div>
      <pre tabIndex={0} className="overflow-x-auto px-4 py-3.5 font-mono text-[13px] leading-relaxed text-content">
        <code>{value}</code>
      </pre>
    </div>
  );
}
