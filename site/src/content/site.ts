export const SITE = {
  url: "https://heftplugins.andrewconnell.com/",
  name: "Heft Plugins for SPFx",
  tagline: "Customize your SPFx build with JSON",
  description:
    "Free, open source Heft plugins for SharePoint Framework (SPFx) projects. Install one, add a few lines to heft.json, and keep Microsoft's build as it is. No patch files.",
  repoUrl: "https://github.com/andrewconnell/heft-plugins",
  author: { name: "Andrew Connell", url: "https://www.andrewconnell.com/" },
} as const;

export function pluginPath(slug: string): string {
  return `/plugins/${slug}/`;
}
