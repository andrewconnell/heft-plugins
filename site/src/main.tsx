import "@fontsource/sora/latin-400.css";
import "@fontsource/sora/latin-500.css";
import "@fontsource/sora/latin-600.css";
import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { App } from "./App";
import { startAnalytics } from "./browser/analytics";
import type { Page } from "./content/types";
import "./index.css";

// The build prerenders every page, and writes its data beside it.
const root = document.getElementById("page:root");
const data = document.getElementById("page:data")?.textContent;
if (!root || !data) throw new Error("This page was not built by tools/prerender.mts");

const page = JSON.parse(data) as Page;
startAnalytics(page.analytics);

hydrateRoot(
  root,
  <StrictMode>
    <App page={page} />
  </StrictMode>,
);
