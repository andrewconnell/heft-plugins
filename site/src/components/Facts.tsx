import { factsOf } from "../content/site";
import type { PluginSummary } from "../content/types";

/** Version, supported SPFx versions and downloads, on a card and a page. */
export function Facts({ plugin, className = "" }: { plugin: PluginSummary; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-muted ${className}`}>
      {factsOf(plugin).map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
}
