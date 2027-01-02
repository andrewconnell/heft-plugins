import { describe, expect, it } from "vitest";
import { absoluteLinks, asSection, parseMarkdown } from "../src/content/markdown.ts";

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
        start: 1,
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

  it("gives the ids that GitHub gives, and never one twice", () => {
    const ids = parse("## Foo\n\n## Foo\n\n## Foo 1\n\n## 🚀 Start").map((block) => block.type === "heading" && block.id);
    expect(ids).toEqual(["foo", "foo-1", "foo-1-1", "-start"]);
  });

  it("keeps a document inside another's page apart: its ids, the links to them, and its headings", () => {
    expect(parseMarkdown("## Options\n\n[See](#options) and [this](https://example.com/#options)", BASE, "runbook:")).toEqual([
      { type: "heading", depth: 3, id: "runbook:options", content: [text("Options")] },
      {
        type: "paragraph",
        content: [
          { type: "link", href: "#runbook:options", content: [text("See")] },
          text(" and "),
          { type: "link", href: "https://example.com/#options", content: [text("this")] },
        ],
      },
    ]);
  });

  it("keeps the number that a list starts at", () => {
    expect(parse("3. Three")).toMatchObject([{ type: "list", start: 3 }]);
  });

  it("resolves reference links in an alert, in any case", () => {
    expect(parse("> [!note]\n> See [docs][d].\n\n[d]: https://x.dev/")).toEqual([
      {
        type: "quote",
        label: "Note",
        blocks: [{ type: "paragraph", content: [text("See "), { type: "link", href: "https://x.dev/", content: [text("docs")] }, text(".")] }],
      },
    ]);
  });

  it("points a link from the root at the repo, and decodes its address", () => {
    const [block] = parse("[a](/docs/site.md?a=1&amp;b=2)");
    expect(block).toMatchObject({ content: [{ href: "https://github.com/o/r/blob/main/docs/site.md?a=1&b=2" }] });
  });

  it("points a relative link at GitHub, and leaves the others", () => {
    const hrefs = parse("[a](RUNBOOK.md) [b](../other/) [c](#options) [d](https://x.dev/)").flatMap((block) =>
      block.type === "paragraph" ? block.content.flatMap((part) => (part.type === "link" ? [part.href] : [])) : [],
    );
    expect(hrefs).toEqual([`${BASE}RUNBOOK.md`, "https://github.com/o/r/blob/main/heft-plugins/other/", "#options", "https://x.dev/"]);
  });

  it("decodes entities, and drops comments", () => {
    expect(parse("a &lt;b&gt; &amp; c<!-- x -->\n\n<!-- hidden -->")).toEqual([{ type: "paragraph", content: [text("a <b> & c")] }]);
  });

  it("refuses what the site cannot show", () => {
    expect(() => parse("<details>x</details>")).toThrow(/HTML/);
    expect(() => parse("a <b>c</b>")).toThrow(/HTML/);
    expect(() => parse("<!-- a --><b>lost</b><!-- b -->")).toThrow(/HTML/);
    expect(() => parse("a &mdash; b")).toThrow(/&mdash;/);
    expect(() => parse("a[^1]\n\n[^1]: note")).toThrow(/footnote/);
    expect(() => parse("![a](b.png)")).toThrow(/image/);
    expect(() => parse("[a](javascript:alert)")).toThrow(/javascript/);
  });
});

describe("absoluteLinks", () => {
  const base = "https://github.com/o/r/blob/main/heft-plugins/x/";
  it.each([
    ["[a](../y/README.md)", "[a](https://github.com/o/r/blob/main/heft-plugins/y/README.md)"],
    ['[`a`](LICENSE "The license")', '[`a`](https://github.com/o/r/blob/main/heft-plugins/x/LICENSE "The license")'],
    ["[LICENSE](LICENSE)", "[LICENSE](https://github.com/o/r/blob/main/heft-plugins/x/LICENSE)"],
    ["- **x**: [a](/docs/a.md)", "- **x**: [a](https://github.com/o/r/blob/main/docs/a.md)"],
    ["| a |\n| --- |\n| [a](a.md) |", "| a |\n| --- |\n| [a](https://github.com/o/r/blob/main/heft-plugins/x/a.md) |"],
    ["[a][b]\n\n[b]: b.md", "[a][b]\n\n[b]: https://github.com/o/r/blob/main/heft-plugins/x/b.md"],
    ['[a](LICENSE "LICENSE")', '[a](https://github.com/o/r/blob/main/heft-plugins/x/LICENSE "LICENSE")'],
    ['[a](b.md "x [y]")', '[a](https://github.com/o/r/blob/main/heft-plugins/x/b.md "x [y]")'],
    ["| a |\n| --- |\n| [a\\|b](c.md) |", "| a |\n| --- |\n| [a\\|b](https://github.com/o/r/blob/main/heft-plugins/x/c.md) |"],
    ["> [a\n> b](c.md)", "> [a\n> b](https://github.com/o/r/blob/main/heft-plugins/x/c.md)"],
    ["[a](foo\\_bar(1).md)", "[a](https://github.com/o/r/blob/main/heft-plugins/x/foo\\_bar(1).md)"],
    ["`[a](b.md)` and [a](b.md)", "`[a](b.md)` and [a](https://github.com/o/r/blob/main/heft-plugins/x/b.md)"],
    ["````md\n```\n[a](b.md)\n```\n````\n\n[a](b.md)", "````md\n```\n[a](b.md)\n```\n````\n\n[a](https://github.com/o/r/blob/main/heft-plugins/x/b.md)"],
  ])("makes %j absolute", (before, after) => {
    expect(absoluteLinks(before, base)).toBe(after);
  });

  it.each(["[a](#options)", "[a](https://stylelint.io)", "<https://stylelint.io>", "`[a](b.md)`", "```md\n[a](b.md)\n```", "a.md"])("leaves %j alone", (text) => {
    expect(absoluteLinks(text, base)).toBe(text);
  });

  // rather than an index.md with a link that goes nowhere
  it.each(["[a]()", "[a](<b c.md>)"])("fails on %j, which it cannot rewrite", (text) => {
    expect(() => absoluteLinks(text, base)).toThrow(/link/);
  });
});

describe("asSection", () => {
  it("drops the title, and moves every other heading one level down", () => {
    expect(asSection("# Runbook\n\nFor agents.\n\n## Steps\n\n1. One\n\n### After\n\nDone.\n")).toBe("For agents.\n\n### Steps\n\n1. One\n\n#### After\n\nDone.");
  });

  it("keeps a line of code that starts with #", () => {
    const code = "```bash\n# not a heading\nnpm test\n```";
    expect(asSection(`# Runbook\n\n## Check\n\n${code}\n`)).toBe(`### Check\n\n${code}`);
  });

  it("keeps a document without a title whole", () => {
    expect(asSection("Text.\n\n## More `code`\n")).toBe("Text.\n\n### More `code`");
  });
});
