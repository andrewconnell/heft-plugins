import type { PluginSummary } from "../content/types";

/** Version, supported SPFx versions and downloads, on a card and a page. */
export function Facts({ plugin, className = "" }: { plugin: PluginSummary; className?: string }) {
  const facts = [`v${plugin.version}`, `SPFx ${plugin.spfx}`];
  if (plugin.downloads) facts.push(`${plugin.downloads.toLocaleString("en-US")} downloads last month`);
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-muted ${className}`}>
      {facts.map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
}
