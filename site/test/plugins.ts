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
