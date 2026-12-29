import { useTheme } from "../browser/theme";
import { SITE } from "../content/site";
import { Icon } from "./Icon";

export function Header() {
  const { theme, toggle } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <header className="sticky top-0 z-50 px-3 pt-3 sm:px-4">
      {/* Inside the banner landmark, so all content sits in a landmark. */}
      <a
        href="#page:main"
        className="sr-only z-[60] rounded-lg bg-card px-4 py-2 font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 rounded-2xl border border-border-subtle bg-surface/85 pr-2 pl-4 backdrop-blur-md supports-[not(backdrop-filter:blur(1px))]:bg-surface">
        <a href="/" className="min-w-0 truncate rounded-lg py-1 text-[17px] font-semibold tracking-tight">
          {SITE.name}
        </a>
        <div className="ml-auto flex items-center gap-1">
          <a
            href={SITE.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-muted transition-colors hover:bg-chip hover:text-content"
          >
            <Icon name="github" className="size-5" />
            <span className="sr-only sm:not-sr-only">GitHub</span>
          </a>
          <button
            type="button"
            onClick={toggle}
            className="needs-js inline-flex size-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-chip hover:text-content"
            aria-label={`Switch to ${next} theme`}
            title={`Switch to ${next} theme`}
          >
            {/* Both icons ship in the HTML; the `dark` class picks one before first paint. */}
            <Icon name="moon" className="size-5 dark:hidden" />
            <Icon name="sun" className="hidden size-5 dark:block" />
          </button>
        </div>
      </div>
    </header>
  );
}
