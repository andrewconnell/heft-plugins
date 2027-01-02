// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App";
import { mount, stubMatchMedia } from "./dom";
import { preset, summary } from "./plugins";

const plugins = [summary({ slug: "stylelint" }), summary({ slug: "bundle-size", category: { id: "webpack", label: "Webpack" }, downloads: 1234 })];

let page: ReturnType<typeof mount>;
function open(url: string, shown = plugins): void {
  history.replaceState(null, "", url);
  page = mount(<App page={{ kind: "home", plugins: shown }} />);
}
const cards = () => [...page.container.querySelectorAll("main h3")].map((heading) => heading.textContent);
const status = () => page.container.querySelector('[role="status"]')?.textContent;

/** Types into the search as a person does, so that React sees the change. */
function search(text: string): void {
  const input = page.container.querySelector('input[type="search"]') as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function choose(label: string): void {
  const button = [...page.container.querySelectorAll("button")].find((candidate) => candidate.textContent === label);
  act(() => button?.click());
}

beforeEach(() => void stubMatchMedia(false));
afterEach(() => page.unmount());

describe("the home page", () => {
  it("lists every plugin, with a link to its page", () => {
    open("/");
    expect(cards()).toEqual(["Stylelint", "Bundle Size"]);
    expect([...page.container.querySelectorAll("main li code")].map((code) => code.textContent)).toEqual(["heft-stylelint-plugin", "heft-bundle-size-plugin"]);
    expect(page.container.querySelector("main h3 a")?.getAttribute("href")).toBe("/plugins/stylelint/");
    expect(page.container.textContent).toContain("1,234 downloads");
  });

  it("filters as someone types, says how many are left, and keeps the search in the URL", () => {
    open("/");
    search("bundle");
    expect(cards()).toEqual(["Bundle Size"]);
    expect(status()).toBe("1 plugin");
    expect(location.search).toBe("?q=bundle");
    search("");
    expect(status()).toBe("2 plugins");
    expect(location.search).toBe("");
  });

  it("filters by category", () => {
    open("/");
    choose("Webpack");
    expect(cards()).toEqual(["Bundle Size"]);
    expect(location.search).toBe("?category=webpack");
    choose("All");
    expect(cards()).toHaveLength(2);
  });

  it("opens a link to a search, and ignores a category that does not exist", () => {
    open("/?q=style&category=nope");
    expect(cards()).toEqual(["Stylelint"]);
  });

  it("offers a way back when nothing matches", () => {
    open("/?q=zzz");
    expect(cards()).toEqual([]);
    choose("Clear the search");
    expect(cards()).toHaveLength(2);
  });

  it("says so when no plugin is published yet", () => {
    open("/", []);
    expect(page.container.textContent).toContain("No plugin is published yet");
    expect(page.container.querySelector('input[type="search"]')).toBeNull();
  });

  describe("with a package that is not a Heft plugin", () => {
    const all = [...plugins, preset({ slug: "jest-config-spfx", description: "Jest config." })];
    const sections = () => [...page.container.querySelectorAll("main section[aria-labelledby]")].map((section) => [section.querySelector("h2")?.textContent, [...section.querySelectorAll("h3")].map((heading) => heading.textContent)]);
    const filters = () => [...page.container.querySelectorAll('[role="group"] button')].map((button) => button.textContent);

    it("lists it in a section of its own, after the plugins, and counts it apart", () => {
      open("/", all);
      expect(sections()).toEqual([
        ["Plugins", ["Stylelint", "Bundle Size"]],
        ["Presets and tools", ["Jest Config SPFx"]],
      ]);
      expect(status()).toBe("2 plugins and 1 preset or tool");
      expect(page.container.textContent).toContain("not Heft plugins");
      // its heading names the group, so its card does not
      const texts = [...page.container.querySelectorAll("main h3")].map((name) => name.closest("li")?.textContent ?? "");
      expect(texts.map((text) => /^(Code quality|Webpack|Presets and tools)/.exec(text)?.[1])).toEqual(["Code quality", "Webpack", undefined]);
    });

    it("has a filter for the group, after the categories of the plugins", () => {
      // "Presets and tools" is before "Webpack" in the alphabet
      open("/", all);
      expect(filters()).toEqual(["All", "Code quality", "Webpack", "Presets and tools"]);
      choose("Presets and tools");
      expect(sections()).toEqual([
        ["Plugins", []],
        ["Presets and tools", ["Jest Config SPFx"]],
      ]);
      expect(status()).toBe("1 preset or tool");
      expect(location.search).toBe("?category=presets-and-tools");
      expect(page.container.textContent).not.toContain("No plugin matches");
    });

    it("has no section for the group when a filter leaves nothing in it", () => {
      open("/?category=webpack", all);
      expect(sections()).toEqual([["Plugins", ["Bundle Size"]]]);
      expect(status()).toBe("1 plugin");
    });

    it("searches the group with the plugins", () => {
      open("/?q=jest", all);
      expect(cards()).toEqual(["Jest Config SPFx"]);
      search("zzz");
      expect(sections()).toEqual([["Plugins", []]]);
      expect(status()).toBe("0 plugins");
      expect(page.container.textContent).toContain("No plugin matches");
    });
  });
});
