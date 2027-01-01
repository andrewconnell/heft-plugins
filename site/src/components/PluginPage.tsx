import { contentsOf } from "../content/contents";
import { npmUrl, shortName } from "../content/site";
import type { PluginPage as Plugin } from "../content/types";
import { CommandChip } from "./CommandChip";
import { Contents } from "./Contents";
import { CopyButton } from "./CopyButton";
import { Facts } from "./Facts";
import { Markdown } from "./Markdown";
import { PluginSlug } from "./PluginSlug";
import { Container, textLink } from "./primitives";

const RUNBOOK = { id: "page:runbook", title: "Agent runbook" };

export function PluginPage({ plugin }: { plugin: Plugin }) {
  const contents = contentsOf(plugin, RUNBOOK);
  return (
    <Container>
      <div className="max-w-3xl pt-10 pb-12 sm:pt-14">
        <p className="text-sm text-muted">
          <a href="/" className={textLink}>
            All plugins
          </a>
          {" / "}
          <a href={`/?category=${plugin.category.id}`} className={textLink}>
            {plugin.category.label}
          </a>
        </p>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight wrap-anywhere sm:text-5xl">{shortName(plugin.name)}</h1>
        <p className="mt-4 text-base leading-relaxed text-pretty text-muted sm:text-lg">{plugin.description}</p>
        <Facts plugin={plugin} className="mt-4" />
        <CommandChip
          className="mt-8"
          tabs={[
            {
              label: "Terminal",
              value: plugin.install,
              kind: "command",
              copyLabel: "Copy install command",
              event: { name: "site/copy_install_command", plugin: plugin.slug },
            },
            {
              label: "Agent",
              value: plugin.agentPrompt,
              kind: "prompt",
              copyLabel: "Copy agent prompt",
              event: { name: "site/copy_agent_prompt", plugin: plugin.slug },
            },
          ]}
        />
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <a href={npmUrl(plugin.name)} className={textLink}>
            npm
          </a>
          <a href={plugin.sourceUrl} className={textLink}>
            Source
          </a>
          <a href={`#${RUNBOOK.id}`} className={textLink}>
            {RUNBOOK.title}
          </a>
        </p>
      </div>
      <PluginSlug value={plugin.slug}>
        <div className="gap-12 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
          <nav aria-label="On this page" className="mb-10 lg:hidden">
            <ul className="flex flex-wrap gap-x-5 text-sm">
              {contents.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className="inline-flex min-h-9 items-center rounded-sm text-muted transition-colors hover:text-content">
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="hidden lg:block">
            <Contents entries={contents} className="sticky top-24 max-h-[calc(100dvh-7rem)]" />
          </div>
          <article className="max-w-3xl min-w-0 wrap-anywhere space-y-4 leading-relaxed text-muted">
            <Markdown blocks={plugin.intro} />
            {plugin.sections.map((section) => (
              <section key={section.id} aria-labelledby={section.id} className="space-y-4 pt-8">
                <h2 id={section.id} className="text-2xl font-semibold tracking-tight text-content">
                  {section.title}
                </h2>
                <Markdown blocks={section.blocks} />
              </section>
            ))}
            <section aria-labelledby={RUNBOOK.id} className="mt-12 space-y-4 border-t border-border-strong pt-10">
              <h2 id={RUNBOOK.id} className="text-2xl font-semibold tracking-tight text-content">
                {RUNBOOK.title}
              </h2>
              <p>
                The steps that an AI agent follows to add this package to your project, with what it checks, what it asks you and how to undo it. Give your agent the prompt, which points to{" "}
                <a href="llms.txt" className={textLink}>
                  the runbook as plain text
                </a>
                , or paste the runbook itself.
              </p>
              <div className="flex flex-wrap gap-3">
                <CopyButton showLabel value={plugin.agentPrompt} label="Copy agent prompt" event={{ name: "site/copy_agent_prompt", plugin: plugin.slug }} />
                <CopyButton showLabel value={plugin.runbook.markdown} label="Copy runbook" />
              </div>
              <Markdown blocks={plugin.runbook.blocks} />
            </section>
          </article>
        </div>
      </PluginSlug>
    </Container>
  );
}
