// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Markdown } from "../src/components/Markdown";
import { parseMarkdown } from "../src/content/markdown.ts";
import { mount } from "./dom";

it("shows more than one table without landmarks that share a name", () => {
  const table = "| a |\n| --- |\n| b |\n";
  const { container, unmount } = mount(<Markdown blocks={parseMarkdown(`${table}\nText\n\n${table}`, "https://example.com/")} />);
  const boxes = [...container.querySelectorAll("table")].map((element) => element.parentElement);
  expect(boxes).toHaveLength(2);
  // a keyboard can still reach each one to scroll it
  expect(boxes.every((box) => box?.tabIndex === 0 && box.getAttribute("aria-label"))).toBe(true);
  expect(container.querySelectorAll('[role="region"]')).toHaveLength(0);
  unmount();
});
