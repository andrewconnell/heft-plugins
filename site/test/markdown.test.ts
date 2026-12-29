import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../src/content/markdown.ts";

const BASE = "https://github.com/o/r/blob/main/heft-plugins/x-plugin/";
const parse = (text: string) => parseMarkdown(text, BASE);
const text = (value: string) => ({ type: "text", text: value });

describe("parseMarkdown", () => {
  it("reads headings, with ids that stay unique", () => {
    expect(parse("## Which rules apply?\n\n## Which rules apply?")).toEqual([
      { type: "heading", depth: 2, id: "which-rules-apply", content: [text("Which rules apply?")] },
      { type: "heading", depth: 2, id: "which-rules-apply-1", content: [text("Which rules apply?")] },
    ]);
  });

  it("keeps asterisks inside code that is inside bold", () => {
    expect(parse('**`No files match "src/**/*.scss".`** Set `files`.')).toEqual([
      {
        type: "paragraph",
        content: [
          { type: "strong", content: [{ type: "code", text: 'No files match "src/**/*.scss".' }] },
          text(" Set "),
          { type: "code", text: "files" },
          text("."),
        ],
      },
    ]);
  });

  it("keeps a code block as it is", () => {
    expect(parse('```json\n{ "a": "<b>" }\n```')).toEqual([{ type: "code", language: "json", value: '{ "a": "<b>" }' }]);
  });

  it("reads a table, with an escaped pipe in a cell", () => {
    expect(parse("| A | B |\n| --- | --- |\n| `x` | y \\| z |")).toEqual([
      { type: "table", header: [[text("A")], [text("B")]], rows: [[[{ type: "code", text: "x" }], [text("y | z")]]] },
    ]);
  });

  it("reads ordered and nested lists", () => {
    expect(parse("1. One\n1. Two\n   - Three")).toEqual([
      {
        type: "list",
        ordered: true,
        items: [
          [{ type: "paragraph", content: [text("One")] }],
          [
            { type: "paragraph", content: [text("Two")] },
            { type: "list", ordered: false, items: [[{ type: "paragraph", content: [text("Three")] }]] },
          ],
        ],
      },
    ]);
  });

  it("reads a GitHub alert as a labelled quote", () => {
    expect(parse("> [!WARNING]\n> Careful.")).toEqual([
      { type: "quote", label: "Warning", blocks: [{ type: "paragraph", content: [text("Careful.")] }] },
    ]);
  });

  it("points a relative link at GitHub, and leaves the others", () => {
    const hrefs = parse("[a](RUNBOOK.md) [b](../other/) [c](#options) [d](https://x.dev/)").flatMap((block) =>
      block.type === "paragraph" ? block.content.flatMap((part) => (part.type === "link" ? [part.href] : [])) : [],
    );
    expect(hrefs).toEqual([`${BASE}RUNBOOK.md`, "https://github.com/o/r/blob/main/heft-plugins/other/", "#options", "https://x.dev/"]);
  });

  it("decodes entities, and drops comments", () => {
    expect(parse("a &lt;b&gt; &amp; c\n\n<!-- hidden -->")).toEqual([{ type: "paragraph", content: [text("a <b> & c")] }]);
  });

  it("refuses what the site cannot show", () => {
    expect(() => parse("<details>x</details>")).toThrow(/HTML/);
    expect(() => parse("a <b>c</b>")).toThrow(/HTML/);
    expect(() => parse("![a](b.png)")).toThrow(/image/);
    expect(() => parse("[a](javascript:alert)")).toThrow(/javascript/);
  });
});
