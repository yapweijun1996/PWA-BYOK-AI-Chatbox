import { describe, expect, it } from "vitest";
import {
  catalogRefreshIntervalMs,
  catalogRefreshRecommended,
} from "../src/model-catalog-freshness";

describe("model catalog freshness", () => {
  it("recommends refresh after 30 minutes without expiring the cache", () => {
    const updated = 1_000_000;
    expect(
      catalogRefreshRecommended(
        updated,
        updated + catalogRefreshIntervalMs - 1,
      ),
    ).toBe(false);
    expect(
      catalogRefreshRecommended(updated, updated + catalogRefreshIntervalMs),
    ).toBe(true);
    expect(catalogRefreshRecommended(updated, updated - 1)).toBe(false);
  });
});
