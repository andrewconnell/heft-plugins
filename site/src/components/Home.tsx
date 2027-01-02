import { useEffect, useState } from "react";
import { filterPlugins } from "../browser/search";
import { countOf, displayName, PACKAGE_GROUP_NOTE, pluginPath, shortName, SITE } from "../content/site";
import type { PluginSummary, Section } from "../content/types";
import { Facts } from "./Facts";
import { Icon } from "./Icon";
import { Markdown } from "./Markdown";
import { Container, inlineCode, textLink } from "./primitives";

/** A card without its category is under a heading that says it. */
function Card({ plugin, category = true }: { plugin: PluginSummary; category?: boolean }) {
  return (
    <li className="relative flex flex-col rounded-2xl border border-border-subtle bg-card p-5 transition-colors hover:border-border-strong sm:p-6">
      {category && <p className="mb-1 text-sm text-muted">{plugin.category.label}</p>}
      <h3 className="text-lg font-semibold tracking-tight wrap-anywhere">
        {/* the link covers the card, so all of it can be clicked */}
        <a href={pluginPath(plugin.slug)} className="after:absolute after:inset-0 after:rounded-2xl">
          {displayName(plugin.slug)}
        </a>
      </h3>
      <p className="mt-1.5 text-sm">
        <code className={inlineCode}>{shortName(plugin.name)}</code>
      </p>
      <p className="mt-3 mb-5 leading-relaxed text-muted">{plugin.description}</p>
      <Facts plugin={plugin} className="mt-auto" />
    </li>
  );
}

function Catalog({ plugins }: { plugins: PluginSummary[] }) {
  // The first render matches the prerendered HTML, which knows no URL query.
  const [filter, setFilter] = useState({ query: "", category: "" });
  // the categories of the plugins in the order of the alphabet, then the group of the other packages
  const categories = [...new Map(plugins.map(({ category }) => [category.id, category])).values()].sort(
    (a, b) => Number(a.notPlugins ?? false) - Number(b.notPlugins ?? false) || a.label.localeCompare(b.label),
  );

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const category = params.get("category") ?? "";
    const known = plugins.some((plugin) => plugin.category.id === category);
    setFilter({ query: params.get("q") ?? "", category: known ? category : "" });
  }, [plugins]);

  const change = (next: typeof filter): void => {
    setFilter(next);
    const params = new URLSearchParams(location.search);
    for (const [name, value] of [["q", next.query.trim()], ["category", next.category]] as const) {
      if (value) params.set(name, value);
      else params.delete(name);
    }
    const search = params.toString();
    history.replaceState(history.state, "", `${location.pathname}${search ? `?${search}` : ""}${location.hash}`);
  };

  const shown = filterPlugins(plugins, filter.query, filter.category);
  // the packages that are not Heft plugins are the last in the list, and get a section of their own
  const others = shown.filter(({ category }) => category.notPlugins);
  const heftPlugins = shown.filter(({ category }) => !category.notPlugins);
  const group = others[0]?.category;
  return (
    <>
      <section aria-labelledby="plugins">
        <h2 id="plugins" className="text-2xl font-semibold tracking-tight">
          Plugins
        </h2>
        <form role="search" className="needs-js mt-6 space-y-4" onSubmit={(event) => event.preventDefault()}>
          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" />
            <input
              type="search"
              aria-label="Search the plugins"
              placeholder="Search the plugins"
              value={filter.query}
              onChange={(event) => change({ ...filter, query: event.target.value })}
              className="h-12 w-full rounded-xl border border-border-strong bg-card pr-4 pl-12 text-base text-content placeholder:text-muted"
            />
          </div>
          <div role="group" aria-label="Category" className="flex flex-wrap gap-2">
            {[{ id: "", label: "All" }, ...categories].map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter.category === id}
                onClick={() => change({ ...filter, category: id })}
                className="min-h-10 rounded-full border border-border-strong bg-card px-4 text-sm font-medium text-content transition-colors hover:border-content/40 aria-pressed:border-transparent aria-pressed:bg-content aria-pressed:text-page"
              >
                {label}
              </button>
            ))}
          </div>
        </form>
        <p role="status" className="mt-6 text-sm text-muted">
          {countOf(shown)}
        </p>
        {heftPlugins.length > 0 && (
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {heftPlugins.map((plugin) => (
              <Card key={plugin.slug} plugin={plugin} />
            ))}
          </ul>
        )}
        {shown.length === 0 && (
          <p className="mt-3 leading-relaxed text-muted">
            No plugin matches.{" "}
            <button type="button" className={textLink} onClick={() => change({ query: "", category: "" })}>
              Clear the search
            </button>
          </p>
        )}
      </section>
      {group && (
        <section aria-labelledby={group.id} className={heftPlugins.length > 0 ? "mt-14" : "mt-8"}>
          <h2 id={group.id} className="text-2xl font-semibold tracking-tight">
            {group.label}
          </h2>
          <p className="mt-2 leading-relaxed text-muted">{PACKAGE_GROUP_NOTE}</p>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((plugin) => (
              <Card key={plugin.slug} plugin={plugin} category={false} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function Home({ plugins, faq }: { plugins: PluginSummary[]; faq?: Section | undefined }) {
  return (
    <Container>
      <section className="max-w-3xl pt-14 pb-12 sm:pt-20">
        <h1 className="text-4xl leading-[1.08] font-semibold tracking-[-0.03em] text-balance sm:text-6xl">{SITE.tagline}</h1>
        <p className="mt-5 text-base leading-relaxed text-pretty text-muted sm:text-lg">{SITE.description}</p>
      </section>
      {plugins.length > 0 ? (
        <Catalog plugins={plugins} />
      ) : (
        <section aria-labelledby="plugins">
          <h2 id="plugins" className="text-2xl font-semibold tracking-tight">
            Plugins
          </h2>
          <p className="mt-4 text-muted">
            No plugin is published yet.{" "}
            <a href={SITE.repoUrl} className={textLink}>
              Follow the work on GitHub
            </a>
          </p>
        </section>
      )}
      {faq && (
        <section aria-labelledby={faq.id} className="mt-16 max-w-3xl space-y-4 leading-relaxed wrap-anywhere text-muted">
          <h2 id={faq.id} className="text-2xl font-semibold tracking-tight text-content">
            {faq.title}
          </h2>
          <Markdown blocks={faq.blocks} />
        </section>
      )}
    </Container>
  );
}
