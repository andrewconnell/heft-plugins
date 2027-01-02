import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadCatalog } from "../src/content/catalog.ts";
import { howToOf } from "../src/content/howto.ts";
import { parseMarkdown } from "../src/content/markdown.ts";
import { renderJsonLd } from "../src/generate/jsonld.ts";

const BASE = "https://github.com/andrewconnell/heft-plugins/blob/main/x/";
const TITLE = "# Runbook: add `x` to an SPFx project\n\n";
const runbook = (text: string) => ({ blocks: parseMarkdown(text, BASE, "runbook:"), markdown: text });

describe("howToOf", () => {
  it("reads each numbered item as a step, with its code and its check as text", () => {
    const text = `${TITLE}## Steps\n\n1. Create a **branch**.\n1. Install:\n\n   \`\`\`bash\n   npm install x\n   \`\`\`\n\n   Check [it](https://example.com/):\n   - one\n   - two\n\n## Undo\n\n1. Remove it.\n`;
    expect(howToOf(runbook(text))).toEqual({
      name: "Add `x` to an SPFx project",
      id: "runbook:steps",
      steps: ["Create a branch.", "Install:\n\nnpm install x\n\nCheck it:\n\n- one\n- two"],
    });
  });

  it("ends at the next heading, so a deploy that needs approval is no step", () => {
    expect(howToOf(runbook(`${TITLE}## Steps\n\n1. Build.\n\n### Deploy, only with approval\n\n1. Deploy.\n`))?.steps).toEqual(["Build."]);
  });

  it("has nothing without the section, and fails on one that it cannot say", () => {
    expect(howToOf(runbook(`${TITLE}## Undo\n\n1. Remove it.\n`))).toBeUndefined();
    expect(() => howToOf(runbook(`${TITLE}## Steps\n\nJust do it.\n`))).toThrow(/no numbered steps/);
    expect(() => howToOf(runbook("## Steps\n\n1. Build.\n"))).toThrow(/title must be/);
  });
});

describe("the packages in this repo", () => {
  it("each have a HowTo in the JSON-LD, with the steps of the runbook", async () => {
    const plugins = await loadCatalog(join(import.meta.dirname, "../.."), () => Promise.resolve({ state: "published", version: "1.0.0" }), { unreleased: true });
    expect(plugins.length).toBeGreaterThan(20);
    for (const plugin of plugins) {
      const script = renderJsonLd({ kind: "plugin", plugin }).join("");
      const graph = (JSON.parse(script.replace(/^<script[^>]*>|<\/script>$/g, "")) as { "@graph": Record<string, unknown>[] })["@graph"];
      const howTo = graph.find((node) => node["@type"] === "HowTo") as { name: string; step: unknown[] } | undefined;
      expect(howTo?.name, plugin.name).toContain("SPFx project");
      expect(howTo?.step.length, plugin.name).toBeGreaterThan(3);
    }
  });
});
