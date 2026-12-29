import type { Block, Inline } from "../content/types";
import { CodeBlock } from "./CodeBlock";
import { isExternal, textLink } from "./primitives";

function InlineContent({ content }: { content: Inline[] }) {
  return content.map((part, i) => {
    switch (part.type) {
      case "text":
        return part.text;
      case "code":
        return (
          <code key={i} className="rounded-md border border-border-subtle bg-chip px-1.5 py-0.5 font-mono text-[0.875em] wrap-anywhere text-content">
            {part.text}
          </code>
        );
      case "strong":
        return (
          <strong key={i} className="font-semibold text-content">
            <InlineContent content={part.content} />
          </strong>
        );
      case "em":
        return (
          <em key={i}>
            <InlineContent content={part.content} />
          </em>
        );
      case "link":
        return (
          <a key={i} href={part.href} className={textLink} {...(isExternal(part.href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            <InlineContent content={part.content} />
          </a>
        );
      case "break":
        return <br key={i} />;
    }
  });
}

function BlockContent({ block }: { block: Block }) {
  switch (block.type) {
    case "heading": {
      // a plugin page's sections are h2, so a README's ### stays h3
      const Tag = block.depth <= 3 ? "h3" : "h4";
      return (
        <Tag id={block.id} className="pt-3 text-lg font-semibold tracking-tight text-content">
          <InlineContent content={block.content} />
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p>
          <InlineContent content={block.content} />
        </p>
      );
    case "code":
      return <CodeBlock language={block.language} value={block.value} />;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag {...(block.ordered ? { start: block.start } : {})} className={`space-y-2 pl-5 marker:text-faint ${block.ordered ? "list-decimal" : "list-disc"}`}>
          {block.items.map((item, i) => (
            <li key={i} className="space-y-2 pl-1">
              <Markdown blocks={item} />
            </li>
          ))}
        </Tag>
      );
    }
    case "table":
      return (
        // scrolls by itself on a phone, so keyboard users must be able to reach it.
        // A group and not a region: regions are landmarks, and need unique names
        <div tabIndex={0} role="group" aria-label="Table" className="overflow-x-auto rounded-xl border border-border-subtle bg-card">
          <table className="w-full min-w-xl text-left text-sm wrap-normal [&_code]:wrap-normal">
            <thead className="border-b border-border-subtle text-content">
              <tr>
                {block.header.map((cell, i) => (
                  <th key={i} scope="col" className="px-4 py-2.5 font-semibold">
                    <InlineContent content={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i} className="border-b border-border-subtle align-top last:border-0">
                  {row.map((cell, j) => (
                    <td key={j} className="px-4 py-3">
                      <InlineContent content={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "quote":
      return (
        <blockquote className="space-y-2 rounded-r-lg border-l-4 border-accent bg-card py-3 pr-4 pl-4">
          {block.label && <p className="font-semibold text-content">{block.label}</p>}
          <Markdown blocks={block.blocks} />
        </blockquote>
      );
  }
}

/** Renders a README's parsed Markdown. */
export function Markdown({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, i) => <BlockContent key={i} block={block} />);
}
