// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Contents } from "../src/components/Contents";
import { ContentsCard } from "../src/components/ContentsCard";
import { PluginSlug } from "../src/components/PluginSlug";
import { type ContentsEntry, contentsOf } from "../src/content/contents.ts";
import { parseMarkdown } from "../src/content/markdown.ts";
import { mount } from "./dom";
import { summary } from "./plugins.ts";

// an id can have any letter, and a browser encodes those in an address
const ENTRIES: ContentsEntry[] = [
  { id: "install", title: "Install", children: [] },
  { id: "configure", title: "Configure", children: [{ id: "watch", title: "Watch mode" }] },
  { id: "options", title: "Options", children: [{ id: "files", title: "files" }, { id: "größe", title: "Größe" }] },
];
const IDS = ["install", "configure", "watch", "options", "files", "größe"];

const sendEvent = vi.fn();
let article: HTMLElement;
/** Where the article starts and ends in the window. */
let place: { top: number; bottom: number };

beforeEach(() => {
  (window as { AhrefsAnalytics?: unknown }).AhrefsAnalytics = { sendEvent };
  place = { top: 200, bottom: 200 + 3000 };
  article = document.createElement("article");
  article.getBoundingClientRect = () => place as DOMRect;
  IDS.forEach((id, i) => {
    const heading = document.createElement("h2");
    heading.id = id;
    // one every 500 pixels
    heading.getBoundingClientRect = () => ({ top: place.top + i * 500, bottom: place.top + i * 500 + 30 }) as DOMRect;
    article.append(heading);
  });
  document.body.append(article);
});
afterEach(() => {
  article.remove();
  sendEvent.mockClear();
  delete (window as { AhrefsAnalytics?: unknown }).AhrefsAnalytics;
});

const show = () =>
  mount(
    <StrictMode>
      <PluginSlug value="stylelint">
        <Contents entries={ENTRIES} />
      </PluginSlug>
    </StrictMode>,
  );
const current = (container: HTMLElement) => [...container.querySelectorAll('[aria-current="true"]')].map((link) => link.getAttribute("href"));
const openGroups = (container: HTMLElement) => [...new Set([...container.querySelectorAll<HTMLElement>("[data-open]")].map((row) => row.dataset.tocGroup))];
const scrollTo = (top: number) =>
  act(async () => {
    place = { top, bottom: top + 3000 };
    window.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
const click = (container: HTMLElement, id: string, init: MouseEventInit = {}) =>
  act(async () => {
    container.querySelector(`a[href="#${id}"]`)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });

it("lists sections, their subheadings and the runbook", () => {
  const parse = (markdown: string, prefix = "") => parseMarkdown(markdown, "https://example.com/", prefix);
  const plugin = {
    ...summary({ slug: "x" }),
    install: "",
    agentPrompt: "",
    sourceUrl: "",
    intro: [],
    sections: [
      { id: "install", title: "Install", blocks: [] },
      { id: "options", title: "Options", blocks: parse("### `files`\n\nText\n\n#### Detail\n\n### Fail on") },
    ],
    runbook: { blocks: parse("## Check first\n\n### Node", "runbook:"), markdown: "" },
  };
  expect(contentsOf(plugin, { id: "page:runbook", title: "Agent runbook" })).toEqual([
    { id: "install", title: "Install", children: [] },
    { id: "options", title: "Options", children: [{ id: "files", title: "files" }, { id: "fail-on", title: "Fail on" }] },
    { id: "page:runbook", title: "Agent runbook", children: [{ id: "runbook:check-first", title: "Check first" }] },
  ]);
});

it("marks the first entry and opens only its group", () => {
  const { container, unmount } = show();
  expect(current(container)).toEqual(["#install"]);
  expect(openGroups(container)).toEqual([]);
  unmount();
});

it("opens the group of the current heading", async () => {
  const { container, unmount } = show();
  await scrollTo(100 - 2 * 500);
  expect(current(container)).toEqual(["#watch"]);
  expect(openGroups(container)).toEqual(["configure"]);
  await scrollTo(100 - 3 * 500);
  expect(current(container)).toEqual(["#options"]);
  expect(openGroups(container)).toEqual(["options"]);
  unmount();
});

it("marks a heading whose id is not English", async () => {
  const { container, unmount } = show();
  await scrollTo(100 - 5 * 500);
  expect(current(container)).toEqual(["#größe"]);
  expect(openGroups(container)).toEqual(["options"]);
  unmount();
});

it("starts where the page already is", () => {
  place = { top: 100 - 4 * 500, bottom: 1000 };
  const { container, unmount } = show();
  expect(current(container)).toEqual(["#files"]);
  expect(openGroups(container)).toEqual(["options"]);
  unmount();
});

it("fills the progress bar", async () => {
  const { container, unmount } = show();
  const bar = container.querySelector('[role="progressbar"]');
  const shown = () => [bar?.getAttribute("aria-valuenow"), bar?.textContent, bar?.querySelector<HTMLElement>("[data-toc-progress-fill]")?.style.width];
  expect(shown()).toEqual(["0", "0%", "0%"]);
  await scrollTo(window.innerHeight - 3000);
  expect(shown()).toEqual(["100", "100%", "100%"]);
  unmount();
});

it("marks the entry of a click, and counts it", async () => {
  const { container, unmount } = show();
  await click(container, "options");
  expect(current(container)).toEqual(["#options"]);
  // headings that the scroll passes do not take the mark
  await scrollTo(100 - 500);
  expect(current(container)).toEqual(["#options"]);
  expect(sendEvent.mock.calls).toEqual([["toc/nav_click", { props: { plugin: "stylelint", headingId: "options" } }]]);
  unmount();
});

it("leaves a click for a new tab alone", async () => {
  const { container, unmount } = show();
  await click(container, "options", { ctrlKey: true });
  await click(container, "options", { metaKey: true });
  expect(current(container)).toEqual(["#install"]);
  expect(sendEvent).not.toHaveBeenCalled();
  unmount();
});

it("stops listening when it goes away", () => {
  const listening = new Set<unknown>();
  const add = vi.spyOn(window, "addEventListener").mockImplementation((_type, listener) => void listening.add(listener));
  const remove = vi.spyOn(window, "removeEventListener").mockImplementation((_type, listener) => void listening.delete(listener));
  const { unmount } = show();
  expect(listening.size).toBeGreaterThan(0);
  unmount();
  expect(listening.size).toBe(0);
  add.mockRestore();
  remove.mockRestore();
});

it("opens the phone's card, and closes it after a link, which it counts", async () => {
  const { container, unmount } = mount(
    <PluginSlug value="stylelint">
      <ContentsCard entries={ENTRIES} />
    </PluginSlug>,
  );
  const button = container.querySelector("button");
  const expanded = () => button?.getAttribute("aria-expanded");
  expect(document.getElementById(button?.getAttribute("aria-controls") ?? "")?.querySelectorAll("a").length).toBe(6);
  expect(expanded()).toBe("false");
  await act(async () => button?.click());
  expect(expanded()).toBe("true");
  await act(async () => button?.click());
  expect(expanded()).toBe("false");
  await act(async () => button?.click());
  await click(container, "options", { metaKey: true });
  expect(expanded()).toBe("true");
  expect(sendEvent).not.toHaveBeenCalled();
  await click(container, "options");
  expect(expanded()).toBe("false");
  expect(sendEvent.mock.calls).toEqual([["toc/nav_click", { props: { plugin: "stylelint", headingId: "options" } }]]);
  unmount();
});
