import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Home } from "./components/Home";
import { PluginPage } from "./components/PluginPage";
import { Container, textLink } from "./components/primitives";
import { TextPage } from "./components/TextPage";
import type { Page } from "./content/types";

function NotFound() {
  return (
    <Container className="pt-20">
      <h1 className="text-4xl font-semibold tracking-tight">This page does not exist</h1>
      <p className="mt-4 text-muted">
        <a href="/" className={textLink}>
          See all the plugins
        </a>
      </p>
    </Container>
  );
}

export function App({ page }: { page: Page }) {
  return (
    <>
      <Header />
      <main id="page:main">
        {page.kind === "home" && <Home plugins={page.plugins} faq={page.faq} />}
        {page.kind === "plugin" && <PluginPage plugin={page.plugin} />}
        {page.kind === "text" && <TextPage page={page.page} />}
        {page.kind === "not-found" && <NotFound />}
      </main>
      <Footer analytics={page.analytics !== undefined} />
    </>
  );
}
