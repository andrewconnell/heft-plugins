import type { PluginSummary } from "../src/content/types.ts";

/** A made-up plugin, for tests that need more than one. */
export function summary(values: Partial<PluginSummary> & { slug: string }): PluginSummary {
  return {
    name: `@andrewconnell/heft-${values.slug}-plugin`,
    description: "Does one thing.",
    category: { id: "quality", label: "Code quality" },
    keywords: [],
    version: "1.0.0",
    spfx: "1.22 to 1.24",
    ...values,
  };
}

/** The group of the packages that are not Heft plugins. */
export const PRESETS = { id: "presets-and-tools", label: "Presets and tools", notPlugins: true } as const;

/** A made-up package that is not a Heft plugin. */
export function preset(values: Partial<PluginSummary> & { slug: string }): PluginSummary {
  return summary({ name: `@andrewconnell/${values.slug}`, category: PRESETS, ...values });
}
