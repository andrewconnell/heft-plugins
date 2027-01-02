// The questions and answers of an "FAQ" section. The page shows the
// section as it is written, and the JSON-LD gets it from here, so the
// two never say different things. See docs/site.md.
import { FAQ_TITLE, plainText } from "./contents.ts";
import type { Section } from "./types.ts";

export { FAQ_TITLE };

export interface Faq {
  question: string;
  /** Plain text, with an empty line between paragraphs. */
  answer: string;
}

/**
 * The questions of the FAQ section, or none without one. Each `###`
 * heading is a question, and the paragraphs under it are its answer.
 * Throws on anything else, so that the JSON-LD never misses a part of
 * what the page shows.
 */
export function faqOf(sections: Section[]): Faq[] {
  const section = sections.find(({ title }) => title === FAQ_TITLE);
  if (!section) return [];
  const faqs: { question: string; paragraphs: string[] }[] = [];
  for (const block of section.blocks) {
    if (block.type === "heading") {
      const question = plainText(block.content);
      if (block.depth !== 3) throw new Error(`the "${FAQ_TITLE}" section has the heading "${question}", which is not a ### question`);
      if (!question.endsWith("?")) throw new Error(`the question "${question}" in the "${FAQ_TITLE}" section does not end with "?"`);
      faqs.push({ question, paragraphs: [] });
      continue;
    }
    const last = faqs.at(-1);
    if (!last) throw new Error(`the "${FAQ_TITLE}" section must start with a ### question`);
    if (block.type !== "paragraph") throw new Error(`the answer to "${last.question}" has a ${block.type}. An answer is paragraphs only`);
    last.paragraphs.push(plainText(block.content));
  }
  if (faqs.length === 0) throw new Error(`the "${FAQ_TITLE}" section has no ### question`);
  return faqs.map(({ question, paragraphs }) => {
    if (paragraphs.length === 0) throw new Error(`the question "${question}" in the "${FAQ_TITLE}" section has no answer`);
    return { question, answer: paragraphs.join("\n\n") };
  });
}
