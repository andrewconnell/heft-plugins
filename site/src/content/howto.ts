// The steps of a runbook. The page shows the runbook as it is written,
// and the JSON-LD gets its steps from here, so the two never say
// different things. See docs/site.md.
import { plainText } from "./contents.ts";
import type { Block, PluginPage } from "./types.ts";

/** The title of the section of steps, in a RUNBOOK.md. */
export const STEPS_TITLE = "Steps";

export interface HowTo {
  /** The runbook's title, such as "Add @andrewconnell/heft-x-plugin to an SPFx project". */
  name: string;
  /** The id of the heading on the page. */
  id: string;
  /** Plain text, with an empty line between the parts of a step. */
  steps: string[];
}

function textOf(block: Block): string {
  switch (block.type) {
    case "heading":
    case "paragraph":
      return plainText(block.content);
    case "code":
      return block.value;
    case "list":
      return block.items.map((item, index) => `${block.ordered ? `${index + 1}.` : "-"} ${textsOf(item)}`).join("\n");
    case "table":
      return [block.header, ...block.rows].map((row) => row.map(plainText).join(" | ")).join("\n");
    case "quote":
      return textsOf(block.blocks);
  }
}

const textsOf = (blocks: Block[]): string => blocks.map(textOf).join("\n\n");

/**
 * The numbered steps under "Steps", up to the next heading. What comes
 * after that heading is not a part of adding the package, such as a
 * deploy that needs approval. Undefined without the section. Throws when
 * the section has no steps, or the runbook has no title to name them.
 */
export function howToOf({ blocks, markdown }: Pick<PluginPage["runbook"], "blocks" | "markdown">): HowTo | undefined {
  const start = blocks.findIndex((block) => block.type === "heading" && plainText(block.content) === STEPS_TITLE);
  const heading = blocks[start];
  if (heading?.type !== "heading") return undefined;
  const rest = blocks.slice(start + 1);
  const end = rest.findIndex((block) => block.type === "heading");
  const steps = (end === -1 ? rest : rest.slice(0, end)).flatMap((block) => (block.type === "list" && block.ordered ? block.items.map(textsOf) : []));
  if (steps.length === 0) throw new Error(`the "${STEPS_TITLE}" section has no numbered steps`);
  const title = /^# Runbook: (.+)$/m.exec(markdown)?.[1]?.trim();
  if (!title) throw new Error('the title must be "# Runbook: " and what the steps do');
  return { name: title.charAt(0).toUpperCase() + title.slice(1), id: heading.id, steps };
}
