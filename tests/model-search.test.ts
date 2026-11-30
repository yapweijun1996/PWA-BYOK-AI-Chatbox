import { describe, expect, it } from "vitest";
import { filterModels } from "../src/model-search";

const options = [{ id: "vendor/alpha-2", name: "Alpha Deux" }, { id: "vendor/beta", name: "Béta" }];
describe("model catalog search", () => {
  it("matches all terms across names, IDs and provider in any order", () => {
    expect(filterModels("openrouter", options, " 2 OPENROUTER alpha ")).toEqual([options[0]]);
    expect(filterModels("openrouter", options, "vendor alpha deux")).toEqual([options[0]]);
    expect(filterModels("openrouter", options, "alpha beta")).toEqual([]);
  });
  it("ignores letter case and preserves catalog order", () => {
    expect(filterModels("openrouter", options, "VENDOR")).toEqual(options);
    expect(filterModels("openrouter", options, "BÉTA")).toEqual([options[1]]);
    expect(filterModels("openrouter", options, " ")).toEqual(options);
  });
});
