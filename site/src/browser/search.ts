import type { PluginSummary } from "../content/types.ts";

/** The plugins that hold every word of `query`, in one category if given. */
export function filterPlugins(plugins: PluginSummary[], query: string, category: string): PluginSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return plugins.filter((plugin) => {
    if (category && plugin.category.id !== category) return false;
    const text = [plugin.name, plugin.description, plugin.category.label, ...plugin.keywords].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
