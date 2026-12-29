// Builds the catalog from the package files. Nothing about one plugin is
// written in site/: a new plugin gets its page without a change here.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CATEGORIES } from "../../../scripts/plugin-rules.mts";
import { parseMarkdown, plainText } from "./markdown.ts";
import type { NpmLookup } from "./npm.ts";
import { pluginPath, SITE } from "./site.ts";
import type { Block, Category, PluginPage, Section } from "./types.ts";

/** A plugin's page, and the runbook that its agent prompt points to. */
export interface CatalogPlugin extends PluginPage {
  runbook: string;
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

const REQUIRED_SECTIONS = ["Install", "Configure", "Options", "Supported versions"];

function readCategory(id: string | undefined): Category {
  if (typeof id !== "string" || !Object.hasOwn(CATEGORIES, id)) throw new Error(`package.json: ${id} is not a category`);
  return { id, label: CATEGORIES[id as keyof typeof CATEGORIES] };
}

/** The names of the options in every schema that heft-plugin.json lists. */
function optionNames(dir: string): string[] {
  const { taskPlugins = [], lifecyclePlugins = [] } = JSON.parse(readFileSync(join(dir, "heft-plugin.json"), "utf8")) as Manifest;
  return [...taskPlugins, ...lifecyclePlugins].flatMap(({ optionsSchema }) => {
    // the build copies the schemas from src to lib
    const file = optionsSchema.replace(/^(\.\/)?lib\//, "src/");
    const schema = JSON.parse(readFileSync(join(dir, file), "utf8")) as { properties?: Record<string, unknown> };
    return Object.keys(schema.properties ?? {});
  });
}

function readReadme(text: string, base: string, description: string, options: string[]): { intro: Block[]; sections: Section[]; spfx: string } {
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

  const table = section("Options").blocks.flatMap((block) => (block.type === "table" ? block.rows : []));
  const documented = table.map(([name]) => plainText(name ?? []));
  for (const option of options) {
    if (!documented.includes(option)) throw new Error(`the options table has no row for ${option}`);
  }

  const versions = section("Supported versions")
    .blocks.flatMap((block) => (block.type === "list" ? block.items.flat() : []))
    .map((block) => (block.type === "paragraph" ? plainText(block.content) : ""));
  const spfx = versions.map((line) => /^SPFx (\d[\w. ]*)$/.exec(line)?.[1]).find(Boolean);
  if (!spfx) throw new Error('"Supported versions" has no item such as "SPFx 1.22 to 1.24"');
  return { intro, sections, spfx };
}

async function loadPlugin(root: string, folder: string, npm: NpmLookup): Promise<CatalogPlugin[]> {
  const dir = join(root, folder);
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageJson;
  const published = await npm(pkg.name);
  if (published.state === "missing") return [];

  const slug = basename(folder).replace(/-plugin$/, "");
  const sourceUrl = `${SITE.repoUrl}/tree/main/${folder}`;
  try {
    const category = readCategory(pkg.category);
    let readme: ReturnType<typeof readReadme>;
    try {
      const base = `${SITE.repoUrl}/blob/main/${folder}/`;
      readme = readReadme(readFileSync(join(dir, "README.md"), "utf8"), base, pkg.description, optionNames(dir));
    } catch (error) {
      throw new Error(`README.md: ${(error as Error).message}`);
    }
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
        agentPrompt: `Read ${new URL(`${pluginPath(slug)}llms.txt`, SITE.url).href} and follow it to add ${pkg.name} to this SPFx project.`,
        sourceUrl,
        ...readme,
        runbook: readFileSync(join(dir, "RUNBOOK.md"), "utf8"),
      },
    ];
  } catch (error) {
    throw new Error(`${folder}/${(error as Error).message}`);
  }
}

/** Every plugin that people can install, sorted by name. */
export async function loadCatalog(root: string, npm: NpmLookup): Promise<CatalogPlugin[]> {
  const versions = JSON.parse(readFileSync(join(root, ".release-please-manifest.json"), "utf8")) as Record<string, string>;
  // a new package waits at 0.0.0 until its first release
  const released = Object.keys(versions).filter((folder) => folder.startsWith("heft-plugins/") && versions[folder] !== "0.0.0");
  const plugins = await Promise.all(released.map((folder) => loadPlugin(root, folder, npm)));
  return plugins.flat().sort((a, b) => a.slug.localeCompare(b.slug));
}
