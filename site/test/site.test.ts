import { describe, expect, it } from "vitest";
import { displayName } from "../src/content/site.ts";

describe("displayName", () => {
  it.each([
    ["stylelint", "Stylelint"],
    ["webpack-config-dump", "Webpack Config Dump"],
    ["csp", "CSP"],
    ["eslint", "ESLint"],
    ["spfx-doctor", "SPFx Doctor"],
    ["jest-config-spfx", "Jest Config SPFx"],
  ])("writes %s as %s", (slug, name) => {
    expect(displayName(slug)).toBe(name);
  });
});
