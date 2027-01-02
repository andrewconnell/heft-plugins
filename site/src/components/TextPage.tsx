import type { TextPage as Text } from "../content/types";
import { Markdown } from "./Markdown";
import { Container, textLink } from "./primitives";

/** A page of text about the site: about, contact or privacy. */
export function TextPage({ page }: { page: Text }) {
  return (
    <Container>
      <article className="max-w-3xl min-w-0 space-y-4 pt-10 pb-12 leading-relaxed wrap-anywhere text-muted sm:pt-14">
        <p className="text-sm">
          <a href="/" className={textLink}>
            All plugins
          </a>
        </p>
        <h1 className="pt-1 pb-2 text-3xl font-semibold tracking-tight text-content sm:text-5xl">{page.title}</h1>
        <Markdown blocks={page.intro} />
        {page.sections.map((section) => (
          <section key={section.id} aria-labelledby={section.id} className="space-y-4 pt-8">
            <h2 id={section.id} className="text-2xl font-semibold tracking-tight text-content">
              {section.title}
            </h2>
            <Markdown blocks={section.blocks} />
          </section>
        ))}
      </article>
    </Container>
  );
}
