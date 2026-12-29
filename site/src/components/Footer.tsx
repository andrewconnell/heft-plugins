import { SITE } from "../content/site";
import { Container, textLink } from "./primitives";

export function Footer({ analytics }: { analytics?: true }) {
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
          {analytics && (
            <p className="max-w-md">
              This site counts visits without cookies: the page, the referrer, the country, the browser, the device, and copies of an install
              command or agent prompt.{" "}
              <a href={`${SITE.repoUrl}/blob/main/docs/site.md#analytics`} className={textLink}>
                What it counts and why
              </a>
            </p>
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
