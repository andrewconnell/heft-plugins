import { SITE } from "../content/site";
import { Container, textLink } from "./primitives";

export function Footer({ analytics }: { analytics: boolean }) {
  return (
    <footer className="mt-20 border-t border-border-subtle bg-surface">
      <Container className="flex flex-col gap-6 py-12 text-sm text-muted sm:flex-row sm:justify-between">
        <div className="space-y-2">
          <p className="text-base font-semibold text-content">{SITE.name}</p>
          <p>
            Built by{" "}
            <a href={SITE.author.url} className={textLink}>
              {SITE.author.name}
            </a>
            . The plugins collect no data.
          </p>
          {/* only when something runs, so the note never claims what a build does not do */}
          {analytics && (
            <>
              <p className="max-w-md">
                Analytics on this site are only for seeing how it's used and what's broken: visits, clicks, errors and session recordings. No ads,
                and your data is never sold. You can change your choice at any time.
              </p>
              <p className="flex gap-4">
                <a href="https://www.andrewconnell.com/pages/privacy-policy/" className={textLink}>
                  Privacy
                </a>
                {/* the consent script opens its preferences in place for exactly this address */}
                <a href="https://www.andrewconnell.com/#cookie-preferences" className={textLink}>
                  Cookie Preferences
                </a>
              </p>
            </>
          )}
        </div>
        <nav aria-label="Project links">
          <ul className="space-y-2">
            <li>
              <a href={SITE.repoUrl} className={textLink}>
                Source on GitHub
              </a>
            </li>
            <li>
              <a href="/llms.txt" className={textLink}>
                llms.txt for AI agents
              </a>
            </li>
            <li>
              <a href={`${SITE.repoUrl}/issues`} className={textLink}>
                Report a problem
              </a>
            </li>
            <li>
              <a href={`${SITE.repoUrl}/blob/main/LICENSE`} className={textLink}>
                MIT license
              </a>
            </li>
          </ul>
        </nav>
      </Container>
    </footer>
  );
}
