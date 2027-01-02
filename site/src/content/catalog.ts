// Builds the catalog from the package files. Nothing about one plugin is
// written in site/: a new plugin gets its page without a change here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CATEGORIES, PACKAGE_GROUP, pageSlug, publishedPackages, readJson, siteLinks } from "../../../scripts/plugin-rules.mts";
import { faqOf } from "./faq.ts";
import { howToOf, STEPS_TITLE } from "./howto.ts";
import { absoluteLinks, asSection, parseMarkdown, plainText } from "./markdown.ts";
import type { NpmLookup } from "./npm.ts";
import { agentUrls, SITE } from "./site.ts";
import type { Block, Category, PluginPage, Section } from "./types.ts";

/** A plugin's page, and the Markdown that agents read. */
export interface CatalogPlugin extends PluginPage {
  readme: string;
  /** The runbook as the page shows it: a section, without its title. */
  runbookSection: string;
}

interface PackageJson {
  name: string;
  description: string;
  version: string;
  category?: string;
  keywords?: string[];
}

interface Manifest {
  taskPlugins?: { optionsSchema: string }[];
  lifecyclePlugins?: { optionsSchema: string }[];
}

const REQUIRED_SECTIONS = ["Install", "Configure", "Supported versions"];

function readCategory(id: string | undefined): Category {
  if (typeof id !== "string" || !Object.hasOwn(CATEGORIES, id)) throw new Error(`package.json: ${id} is not a category`);
  return { id, label: CATEGORIES[id as keyof typeof CATEGORIES], ...(id === PACKAGE_GROUP ? { notPlugins: true as const } : {}) };
}

/** The names of the options in every schema that heft-plugin.json lists. */
function optionNames(dir: string): string[] {
  const { taskPlugins = [], lifecyclePlugins = [] } = readJson<Manifest>(join(dir, "heft-plugin.json"));
  return [...taskPlugins, ...lifecyclePlugins].flatMap(({ optionsSchema }) => {
    // the build copies the schemas from src to lib
    const file = optionsSchema.replace(/^(\.\/)?lib\//, "src/");
    const schema = readJson<{ properties?: Record<string, unknown> }>(join(dir, file));
    return Object.keys(schema.properties ?? {});
  });
}

function readReadme(text: string, base: string, description: string, options: string[] | undefined): { intro: Block[]; sections: Section[]; spfx: string } {
  const intro: Block[] = [];
  const sections: Section[] = [];
  for (const block of parseMarkdown(text, base)) {
    if (block.type === "heading" && block.depth === 1) continue;
    if (block.type === "heading" && block.depth === 2) sections.push({ id: block.id, title: plainText(block.content), blocks: [] });
    else (sections.at(-1)?.blocks ?? intro).push(block);
  }
  const [first] = intro;
  if (first?.type === "paragraph" && plainText(first.content) === description) intro.shift();

  const section = (title: string): Section => {
    const found = sections.find((candidate) => candidate.title === title);
    if (!found) throw new Error(`the section "${title}" is missing`);
    return found;
  };
  REQUIRED_SECTIONS.forEach(section);
  // fails here, with the file's name, and not when the page is written
  faqOf(sections);

  if (options) {
    const table = section("Options").blocks.flatMap((block) => (block.type === "table" ? block.rows : []));
    const documented = table.map(([name]) => plainText(name ?? []));
    for (const option of options) {
      if (!documented.includes(option)) throw new Error(`the options table has no row for ${option}`);
    }
  }

  const versions = section("Supported versions")
    .blocks.flatMap((block) => (block.type === "list" ? block.items.flat() : []))
    .map((block) => (block.type === "paragraph" ? plainText(block.content) : ""));
  const spfx = versions.map((line) => /^SPFx (\d[\w. ]*)$/.exec(line)?.[1]).find(Boolean);
  if (!spfx) throw new Error('"Supported versions" has no item such as "SPFx 1.22 to 1.24"');
  return { intro, sections, spfx };
}

/** A runbook leaves the package here, so its Markdown says where the README is. */
function readRunbook(text: string, base: string, slug: string): Pick<CatalogPlugin, "runbook" | "runbookSection"> {
  // a colon is never in an id that a README's heading gets
  const blocks = parseMarkdown(text, base, "runbook:");
  // the page has its own heading in place of the title, which is now one level down
  const [first] = blocks;
  if (first?.type === "heading" && first.depth === 2) blocks.shift();
  const more = `## More\n\n- \`README.md\` of this package: ${agentUrls(slug).markdown}\n- Every plugin: ${agentUrls().runbook}\n`;
  const absolute = absoluteLinks(text, base);
  const runbook = { blocks, markdown: `${absolute.trimEnd()}\n\n${more}` };
  // fails here, with the file's name, and not when the page is written
  if (!howToOf(runbook)) throw new Error(`the section "${STEPS_TITLE}" is missing`);
  return { runbook, runbookSection: asSection(absolute) };
}

/** Runs `read`, and names the file when it fails. */
function inFile<T>(file: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
}

async function loadPlugin(root: string, folder: string, released: boolean, npm: NpmLookup): Promise<CatalogPlugin[]> {
  const dir = join(root, folder);
  const pkg = readJson<PackageJson>(join(dir, "package.json"));
  const published = released ? await npm(pkg.name) : ({ state: "missing" } as const);
  const slug = pageSlug(folder);
  const sourceUrl = `${SITE.repoUrl}/tree/main/${folder}`;
  try {
    const category = readCategory(pkg.category);
    // only a Heft plugin has a manifest, and options in heft.json
    const options = folder.startsWith("heft-plugins/") ? inFile("heft-plugin.json", () => optionNames(dir)) : undefined;
    const base = `${SITE.repoUrl}/blob/main/${folder}/`;
    // on npm this line leads to the page, so on the page it would lead nowhere
    const markdown = readFileSync(join(dir, "README.md"), "utf8").replace(`${siteLinks(slug)}\n\n`, "");
    const readme = inFile("README.md", () => readReadme(markdown, base, pkg.description, options));
    const agentFiles = {
      readme: inFile("README.md", () => absoluteLinks(markdown, base)),
      ...inFile("RUNBOOK.md", () => readRunbook(readFileSync(join(dir, "RUNBOOK.md"), "utf8"), base, slug)),
    };
    // after the checks, so that a new plugin fails on its own pull request
    if (published.state === "missing") return [];
    return [
      {
        slug,
        name: pkg.name,
        description: pkg.description,
        category,
        keywords: pkg.keywords ?? [],
        version: published.state === "published" ? published.version : pkg.version,
        ...(published.state === "published" && published.downloads !== undefined ? { downloads: published.downloads } : {}),
        install: `npm install --save-dev ${pkg.name}`,
        agentPrompt: `Read ${agentUrls(slug).runbook} and follow it to add ${pkg.name} to this SPFx project.`,
        sourceUrl,
        ...readme,
        ...agentFiles,
      },
    ];
  } catch (error) {
    throw new Error(`${folder}/${(error as Error).message}`);
  }
}

/**
 * Every package that people can install: the plugins, sorted by name, then
 * the packages that are not Heft plugins. `unreleased` adds the ones that
 * wait for their first release.
 */
export async function loadCatalog(root: string, npm: NpmLookup, { unreleased = false } = {}): Promise<CatalogPlugin[]> {
  const versions = readJson<Record<string, string>>(join(root, ".release-please-manifest.json"));
  const folders = publishedPackages(root);
  // a new package waits at 0.0.0 until its first release
  const isReleased = (folder: string): boolean => unreleased || (versions[folder] ?? "0.0.0") !== "0.0.0";
  const plugins = await Promise.all(folders.map((folder) => loadPlugin(root, folder, isReleased(folder), npm)));
  const group = (plugin: CatalogPlugin): number => (plugin.category.notPlugins ? 1 : 0);
  return plugins.flat().sort((a, b) => group(a) - group(b) || a.slug.localeCompare(b.slug));
}
