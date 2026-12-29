// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PluginPage } from "../src/components/PluginPage";
import { parseMarkdown } from "../src/content/markdown.ts";
import { mount } from "./dom";
import { summary } from "./plugins.ts";

const BASE = "https://example.com/";
const plugin = {
  ...summary({ slug: "x" }),
  install: "npm install x",
  agentPrompt: "Read x",
  sourceUrl: "",
  intro: [],
  sections: [{ id: "steps", title: "Steps", blocks: [] }],
  runbook: { blocks: parseMarkdown("## Steps\n\nCreate a branch.", BASE, "runbook:"), markdown: "# Runbook\n" },
};

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

it("shows the runbook in a section that the page links to", () => {
  const { container, unmount } = mount(<PluginPage plugin={plugin} />);
  const link = [...container.querySelectorAll("nav a")].find((element) => element.textContent === "Agent runbook");
  const section = document.getElementById(link?.getAttribute("href")?.slice(1) ?? "")?.closest("section");
  expect(section?.textContent).toContain("Create a branch.");
  expect(section?.querySelector("h3")?.textContent).toBe("Steps");
  const ids = [...container.querySelectorAll("[id]")].map((element) => element.id);
  expect(ids).toEqual([...new Set(ids)]);
  unmount();
});

it("copies the agent prompt and the runbook, and says so on the button", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const { container, unmount } = mount(<PluginPage plugin={plugin} />);
  const buttons = [...container.querySelectorAll<HTMLButtonElement>("article section button")];
  expect(buttons.map((button) => button.textContent)).toEqual(["Copy agent prompt", "Copy runbook"]);
  for (const button of buttons) {
    await act(async () => button.click());
    expect(button.querySelector('[aria-hidden="true"]:not(svg)')?.textContent).toBe("Copied");
    expect(button.querySelector("[aria-live]")?.textContent).toBe("Copied");
  }
  expect(writeText.mock.calls).toEqual([["Read x"], ["# Runbook\n"]]);
  act(() => vi.advanceTimersByTime(2000));
  expect(buttons[1]?.textContent).toBe("Copy runbook");
  // the label coming back is not news, so a screen reader must not announce it
  expect(buttons[1]?.querySelector("[aria-live]")?.textContent).toBe("");
  unmount();
});
