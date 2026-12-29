// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { trackEvent } from "../src/browser/analytics";
import { CopyButton } from "../src/components/CopyButton";
import { renderPage } from "../src/generate/page.ts";
import { mount } from "./dom";
import { summary } from "./plugins.ts";

const TEMPLATE = "<head><!--app-head--></head><body><!--agent-links--><!--app-html--><!--app-data--></body>";
const target = window as { AhrefsAnalytics?: unknown };

afterEach(() => {
  delete target.AhrefsAnalytics;
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

describe("the Ahrefs tag", () => {
  it("is on a page only when the build turns analytics on", () => {
    expect(renderPage(TEMPLATE, "", { kind: "not-found" })).not.toContain("ahrefs");
    expect(renderPage(TEMPLATE, "", { kind: "not-found", analytics: true })).toMatch(
      /<script src="https:\/\/analytics\.ahrefs\.com\/analytics\.js" data-key="[^"]+" data-no-link-click data-no-form-submit async><\/script>/,
    );
  });
});

describe("the footer", () => {
  const footer = (analytics?: true) => {
    const { container, unmount } = mount(<App page={{ kind: "not-found", ...(analytics && { analytics }) }} />);
    const text = container.querySelector("footer")?.textContent;
    unmount();
    return text;
  };

  it("says what is counted only when something is", () => {
    expect(footer()).not.toContain("counts visits");
    expect(footer(true)).toContain("counts visits without cookies");
  });
});

describe("trackEvent", () => {
  it("sends the event to Ahrefs", () => {
    const sendEvent = vi.fn();
    target.AhrefsAnalytics = { sendEvent };
    trackEvent("site/copy_install_command", { plugin: "stylelint" });
    expect(sendEvent).toHaveBeenCalledWith("site/copy_install_command", { props: { plugin: "stylelint" } });
  });

  it("does nothing without Ahrefs, and never throws", () => {
    expect(() => trackEvent("site/copy_agent_prompt", { plugin: "x" })).not.toThrow();
    target.AhrefsAnalytics = {
      sendEvent: () => {
        throw new Error("blocked");
      },
    };
    expect(() => trackEvent("site/copy_agent_prompt", { plugin: "x" })).not.toThrow();
  });
});

it("counts both copy buttons of a plugin's page, each as its own event", async () => {
  const sendEvent = vi.fn();
  target.AhrefsAnalytics = { sendEvent };
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} }, configurable: true });
  const plugin = { ...summary({ slug: "x" }), install: "npm install x", agentPrompt: "Read x", sourceUrl: "", intro: [], sections: [], runbook: { blocks: [], markdown: "" } };
  const { container, unmount } = mount(<App page={{ kind: "plugin", plugin }} />);
  for (const label of ["Copy install command", "Copy agent prompt"]) {
    await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click());
  }
  unmount();
  expect(sendEvent.mock.calls).toEqual([
    ["site/copy_install_command", { props: { plugin: "x" } }],
    ["site/copy_agent_prompt", { props: { plugin: "x" } }],
  ]);
});

describe("CopyButton", () => {
  const click = async (writeText: () => Promise<void>) => {
    const sendEvent = vi.fn();
    target.AhrefsAnalytics = { sendEvent };
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container, unmount } = mount(<CopyButton value="v" label="Copy" event={{ name: "site/copy_agent_prompt", plugin: "x" }} />);
    await act(async () => container.querySelector("button")?.click());
    unmount();
    return sendEvent;
  };

  it("counts a copy that worked, and not one that failed", async () => {
    expect(await click(async () => {})).toHaveBeenCalledExactlyOnceWith("site/copy_agent_prompt", { props: { plugin: "x" } });
    expect(await click(() => Promise.reject(new Error("denied")))).not.toHaveBeenCalled();
  });
});
