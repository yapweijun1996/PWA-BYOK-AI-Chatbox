import { describe, expect, it } from "vitest";
import { searchHighlightRanges } from "../src/search-highlight";

describe("model search highlighting", () => {
  it("marks all terms and repeated or overlapping matches without changing source text", () => {
    expect(searchHighlightRanges("Alpha ALPHA beta", "alpha beta")).toEqual([
      [0, 5],
      [6, 11],
      [12, 16],
    ]);
    expect(searchHighlightRanges("banana", "ana nan")).toEqual([[1, 6]]);
    expect(searchHighlightRanges("model", "  ")).toEqual([]);
    expect(searchHighlightRanges("model", "missing")).toEqual([]);
  });
  it("maps normalized text and surrogate pairs to complete source characters", () => {
    expect(searchHighlightRanges("Béta", "BÉTA")).toEqual([[0, 4]]);
    expect(searchHighlightRanges("Ａ😀B", "a 😀")).toEqual([[0, 3]]);
    expect(searchHighlightRanges("e\u0301", "é")).toEqual([[0, 2]]);
  });
});
