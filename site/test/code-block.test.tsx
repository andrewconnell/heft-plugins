// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CodeBlock } from "../src/components/CodeBlock";
import { PluginSlug } from "../src/components/PluginSlug";
import type { CodeToken } from "../src/content/types.ts";
import { mount } from "./dom";

const VALUE = '{\n  "a": 1\n}';
const TOKENS: CodeToken[] = [["p", 1], ["", 3], ["nt", 3], ["p", 1], ["", 1], ["mi", 1], ["", 1], ["p", 1]];

const sendEvent = vi.fn();
let writeText = vi.fn(async (_text: string) => {});
beforeEach(() => {
  writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  (window as { AhrefsAnalytics?: unknown }).AhrefsAnalytics = { sendEvent };
});
afterEach(() => {
  sendEvent.mockClear();
  delete (window as { AhrefsAnalytics?: unknown }).AhrefsAnalytics;
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

function show(blocks: { language: string; value: string; tokens?: CodeToken[] }[]) {
  const { container, unmount } = mount(
    <PluginSlug value="stylelint">
      {blocks.map((block, i) => (
        <CodeBlock key={i} {...block} />
      ))}
    </PluginSlug>,
  );
  const frames = [...container.querySelectorAll<HTMLElement>(".code-block")];
  const button = (label: string, block = 0) => frames[block]?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) as HTMLButtonElement;
  const click = (label: string, block = 0) => act(async () => button(label, block).click());
  return { frames, button, click, unmount };
}

it("renders each line, and exactly the snippet", () => {
  const { frames, unmount } = show([
    { language: "json", value: VALUE, tokens: TOKENS },
    { language: "ts", value: "/* a\n\nb */ c", tokens: [["cm", 10], ["", 2]] },
    { language: "", value: "a\n\nb" },
  ]);
  expect(frames.map((frame) => frame.querySelector("pre")?.textContent)).toEqual([VALUE, "/* a\n\nb */ c", "a\n\nb"]);
  expect(frames.map((frame) => frame.querySelectorAll(".line").length)).toEqual([3, 3, 3]);
  expect(frames[0]?.querySelector(".nt")?.textContent).toBe('"a"');
  expect([...(frames[1]?.querySelectorAll(".cm") ?? [])].map((part) => part.textContent)).toEqual(["/* a\n", "\n", "b */"]);
  unmount();
});

it("starts with line numbers on and wrapping off", () => {
  const { frames, button, unmount } = show([{ language: "json", value: VALUE, tokens: TOKENS }]);
  expect(frames[0]?.dataset).toMatchObject({ linenos: "true", wrap: "false", digits: "1" });
  expect(button("Toggle line numbers").getAttribute("aria-pressed")).toBe("true");
  expect(button("Toggle line wrap").getAttribute("aria-pressed")).toBe("false");
  unmount();
});

it("makes room for the widest number", () => {
  const { frames, unmount } = show([{ language: "", value: Array(12).fill("a").join("\n") }]);
  expect(frames[0]?.dataset.digits).toBe("2");
  unmount();
});

it("copies the snippet and says so", async () => {
  const { frames, click, unmount } = show([{ language: "json", value: VALUE, tokens: TOKENS }]);
  await click("Copy code");
  expect(writeText.mock.calls).toEqual([[VALUE]]);
  expect(frames[0]?.querySelector("[aria-live]")?.textContent).toBe("Copied");
  expect(sendEvent.mock.calls).toEqual([["code_block/copy", { props: { plugin: "stylelint", language: "json" } }]]);
  unmount();
});

it("says when a copy failed, and does not count it", async () => {
  writeText.mockRejectedValue(new Error("denied"));
  const { frames, click, unmount } = show([{ language: "json", value: VALUE, tokens: TOKENS }]);
  await click("Copy code");
  expect(frames[0]?.querySelector("[aria-live]")?.textContent).toBe("Copy failed");
  expect(sendEvent).not.toHaveBeenCalled();
  unmount();
});

it("reports each toggle with its new state", async () => {
  const { frames, click, button, unmount } = show([{ language: "json", value: VALUE, tokens: TOKENS }]);
  await click("Toggle line numbers");
  await click("Toggle line wrap");
  await click("Toggle line wrap");
  expect(frames[0]?.dataset).toMatchObject({ linenos: "false", wrap: "false" });
  expect(button("Toggle line numbers").getAttribute("aria-pressed")).toBe("false");
  expect(sendEvent.mock.calls).toEqual([
    ["code_block/toggle_linenos", { props: { plugin: "stylelint", on: "false" } }],
    ["code_block/toggle_wrap", { props: { plugin: "stylelint", on: "true" } }],
    ["code_block/toggle_wrap", { props: { plugin: "stylelint", on: "false" } }],
  ]);
  unmount();
});

it("keeps each block's state apart", async () => {
  const block = { language: "json", value: VALUE, tokens: TOKENS };
  const { frames, click, unmount } = show([block, block]);
  await click("Toggle line wrap", 1);
  expect(frames.map((frame) => frame.dataset.wrap)).toEqual(["false", "true"]);
  unmount();
});

it("calls a fence without a language text", async () => {
  const { frames, click, unmount } = show([{ language: "", value: "a" }]);
  await click("Copy code");
  expect(frames[0]?.querySelector("pre")?.getAttribute("aria-label")).toBe("text code");
  expect(sendEvent.mock.calls[0]?.[1]).toEqual({ props: { plugin: "stylelint", language: "text" } });
  unmount();
});
