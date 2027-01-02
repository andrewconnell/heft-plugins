// The data that pages render. The build writes it as JSON into each page,
// so everything here must survive JSON.stringify.

export type Inline =
  | { type: "text" | "code"; text: string }
  | { type: "strong" | "em"; content: Inline[] }
  | { type: "link"; href: string; content: Inline[] }
  | { type: "break" };

/** A piece of code: Chroma's CSS class, or "", and how many characters it has. */
export type CodeToken = [className: string, length: number];

export type Block =
  | { type: "heading"; depth: number; id: string; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "code"; language: string; value: string; /** Together as long as `value`. Left out for plain text. */ tokens?: CodeToken[] }
  | { type: "list"; ordered: boolean; start?: number; items: Block[][] }
  | { type: "table"; header: Inline[][]; rows: Inline[][][] }
  | { type: "quote"; label?: string; blocks: Block[] };

export interface Category {
  id: string;
  label: string;
  /**
   * Set for the group of the packages that are not Heft plugins. The site
   * lists it apart, after the categories of the plugins.
   */
  notPlugins?: true;
}

/** What the home page shows and searches. */
export interface PluginSummary {
  /** The page's path. The folder name, without `-plugin` for a Heft plugin. */
  slug: string;
  name: string;
  description: string;
  category: Category;
  keywords: string[];
  version: string;
  /** Downloads in the last month. Left out when npm did not answer. */
  downloads?: number;
  /** Such as "1.22 to 1.24". */
  spfx: string;
}

export interface Section {
  id: string;
  title: string;
  blocks: Block[];
}

export interface PluginPage extends PluginSummary {
  install: string;
  agentPrompt: string;
  sourceUrl: string;
  /** The README between its title and its first section. */
  intro: Block[];
  sections: Section[];
  /** What an agent follows to add the plugin. */
  runbook: {
    blocks: Block[];
    /** The same text as in llms.txt, to copy. */
    markdown: string;
  };
}

/** A page of text about the site: about, contact or privacy. */
export interface TextPage {
  /** The page's path: "about" is at /about/. */
  slug: string;
  title: string;
  description: string;
  /** The schema.org type of the page. */
  type: "AboutPage" | "ContactPage" | "WebPage";
  /** The text between the title and the first section. */
  intro: Block[];
  sections: Section[];
}

export type Page = (
  | { kind: "home"; plugins: PluginSummary[]; /** The questions under the plugins. See content/home.md. */ faq?: Section }
  | { kind: "plugin"; plugin: PluginPage }
  | { kind: "text"; page: TextPage }
  | { kind: "not-found" }
) & {
  /** Set in the build that is deployed and in the copy that the browser tests use. */
  analytics?: Analytics;
};

/** The ids of the analytics that run. Each is optional, and one that is not set leaves its system off. */
export interface Analytics {
  ahrefsKey?: string | undefined;
  /** The connection string. */
  appInsights?: string | undefined;
  cloudflareToken?: string | undefined;
  ga4Id?: string | undefined;
  clarityId?: string | undefined;
}
