import { describe, expect, it } from "vitest";
import { filterPlugins } from "../src/browser/search.ts";
import { summary } from "./plugins.ts";

const plugins = [
  summary({ slug: "stylelint", description: "Checks the stylesheets.", keywords: ["scss", "lint"] }),
  summary({ slug: "bundle-size", description: "Reports sizes.", category: { id: "webpack", label: "Webpack" } }),
];
const found = (query: string, category = "") => filterPlugins(plugins, query, category).map((plugin) => plugin.slug);

describe("filterPlugins", () => {
  it("shows everything until someone searches", () => {
    expect(found("")).toEqual(["stylelint", "bundle-size"]);
    expect(found("   ")).toEqual(["stylelint", "bundle-size"]);
  });

  it("looks in the name, description, keywords and category, in any case", () => {
    expect(found("StyleLint")).toEqual(["stylelint"]);
    expect(found("sizes")).toEqual(["bundle-size"]);
    expect(found("SCSS")).toEqual(["stylelint"]);
    expect(found("webpack")).toEqual(["bundle-size"]);
  });

  it("needs every word, in any order", () => {
    expect(found("lint  scss")).toEqual(["stylelint"]);
    expect(found("lint sizes")).toEqual([]);
  });

  it("combines with the category", () => {
    expect(found("", "webpack")).toEqual(["bundle-size"]);
    expect(found("scss", "webpack")).toEqual([]);
  });
});
