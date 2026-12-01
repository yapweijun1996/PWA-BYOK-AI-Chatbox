import { describe, expect, it } from "vitest";
import {
  cleanFavorites,
  cleanSelections,
  filterSavedModels,
  removeFavoriteModels,
  restoreFavoriteModels,
  matchesPrice,
  matchesPriceRange,
  parsePriceRange,
  moveFavorite,
  sortModelSelections,
  modelKey,
  recordModelSelection,
} from "../src/model-preferences";
import { backupPreferences, mergeSettings } from "../src/data-contracts";
import { applySettingsEdit } from "../src/settings-edit";

describe("model preferences", () => {
  it("normalizes invalid and duplicate entries and bounds stored data", () => {
    const refs = [
      { provider: "openai", id: "a" },
      { provider: "openai", id: "a" },
      { provider: "bad", id: "a" },
      { provider: "lmstudio", id: "" },
    ];
    expect(cleanFavorites(refs)).toEqual([{ provider: "openai", id: "a" }]);
    expect(
      cleanSelections([
        { provider: "openai", id: "a", count: -1, lastSelected: 1 },
        { provider: "openai", id: "b", count: 1, lastSelected: 2 },
      ]),
    ).toHaveLength(1);
    expect(modelKey("openai", "a:b")).not.toEqual(
      modelKey("openrouter", "a:b"),
    );
  });
  it("tracks repeated selections and preserves favorites through settings and backups", () => {
    const first = recordModelSelection([], "openai", "a", 10);
    const twice = recordModelSelection(first, "openai", "a", 20);
    expect(twice).toEqual([
      { provider: "openai", id: "a", count: 2, lastSelected: 20 },
    ]);
    const old = mergeSettings(undefined);
    const edited = applySettingsEdit(old, old, {
      ...old,
      favoriteModels: [{ provider: "openai", id: "a" }],
      modelSelections: twice,
    });
    const restored = mergeSettings(backupPreferences(edited).preferences);
    expect(restored.favoriteModels).toEqual([{ provider: "openai", id: "a" }]);
    expect(restored.modelSelections).toEqual(twice);
    expect(
      applySettingsEdit(edited, old, { ...old, theme: "dark" }).favoriteModels,
    ).toEqual(edited.favoriteModels);
  });
  it("distinguishes zero, nonzero and unknown text prices", () => {
    const zero = { id: "zero", pricing: { input: 0, output: 0 } };
    const paid = { id: "paid", pricing: { input: 0, output: 0.001 } };
    const unknown = { id: "unknown" };
    expect(matchesPrice(zero, "zero")).toBe(true);
    expect(matchesPrice(paid, "paid")).toBe(true);
    expect(matchesPrice(unknown, "unknown")).toBe(true);
    expect(matchesPrice(unknown, "zero")).toBe(false);
    expect(matchesPrice(unknown, "paid")).toBe(false);
  });
});

describe("shortcut management and price ranges", () => {
  it("moves favorites without mutating or losing provider identity", () => {
    const favorites = [
      { provider: "openai" as const, id: "a" },
      { provider: "openrouter" as const, id: "a" },
      { provider: "lmstudio" as const, id: "c" },
    ];
    expect(moveFavorite(favorites, "openrouter", "a", -1)).toEqual([
      favorites[1],
      favorites[0],
      favorites[2],
    ]);
    expect(moveFavorite(favorites, "openai", "a", -1)).toBe(favorites);
    expect(moveFavorite(favorites, "openai", "missing", 1)).toBe(favorites);
    expect(favorites[0].provider).toBe("openai");
  });
  it("sorts usage deterministically and persists its preference", () => {
    const rows = [
      { provider: "openai" as const, id: "z", count: 2, lastSelected: 10 },
      { provider: "openrouter" as const, id: "a", count: 1, lastSelected: 30 },
      { provider: "lmstudio" as const, id: "b", count: 2, lastSelected: 20 },
    ];
    expect(sortModelSelections(rows, "most").map((x) => x.id)).toEqual([
      "b",
      "z",
      "a",
    ]);
    expect(sortModelSelections(rows, "recent").map((x) => x.id)).toEqual([
      "a",
      "b",
      "z",
    ]);
    expect(sortModelSelections(rows, "model").map((x) => x.id)).toEqual([
      "a",
      "b",
      "z",
    ]);
    const original = mergeSettings(undefined);
    const edited = applySettingsEdit(original, original, {
      ...original,
      frequentModelSort: "recent",
    });
    expect(
      mergeSettings(backupPreferences(edited).preferences).frequentModelSort,
    ).toBe("recent");
    expect(
      mergeSettings({ frequentModelSort: "bogus" as never }).frequentModelSort,
    ).toBe("most");
  });
  it("uses inclusive USD per million bounds and excludes unknown prices", () => {
    const inputs = {
      inputMin: "1",
      inputMax: "2",
      outputMin: "2",
      outputMax: "4",
    };
    const parsed = parsePriceRange(inputs);
    expect(parsed.error).toBeUndefined();
    expect(parsed.active).toBe(true);
    expect(
      matchesPriceRange(
        { id: "exact", pricing: { input: 0.000001, output: 0.000004 } },
        parsed.bounds!,
      ),
    ).toBe(true);
    expect(
      matchesPriceRange(
        { id: "expensive", pricing: { input: 0.0000021, output: 0.000002 } },
        parsed.bounds!,
      ),
    ).toBe(false);
    expect(matchesPriceRange({ id: "unknown" }, parsed.bounds!)).toBe(false);
    const tiny = parsePriceRange({
      ...inputs,
      inputMin: "0",
      inputMax: "0.00000000000000001",
      outputMin: "",
      outputMax: "",
    });
    expect(
      matchesPriceRange(
        { id: "too-expensive", pricing: { input: 1e-20, output: 0 } },
        tiny.bounds!,
      ),
    ).toBe(false);
    expect(parsePriceRange({ ...inputs, inputMin: "-1" }).error).toBe(
      "invalid",
    );
    expect(parsePriceRange({ ...inputs, inputMin: "2e3" }).error).toBe(
      "invalid",
    );
    expect(parsePriceRange({ ...inputs, inputMin: "3" }).error).toBe("order");
    expect(
      parsePriceRange({
        inputMin: "",
        inputMax: "",
        outputMin: "",
        outputMax: "",
      }).active,
    ).toBe(false);
  });
});

describe("saved model search and batch removal", () => {
  it("restores removed models in their old order while preserving later edits", () => {
    const before = ["a", "b", "c", "d"].map((id) => ({
      provider: "openai" as const,
      id,
    }));
    const external = { provider: "lmstudio" as const, id: "new" };
    expect(
      restoreFavoriteModels([before[0], before[3], external], before, [
        before[1],
        before[2],
      ]),
    ).toEqual([...before, external]);
    expect(
      restoreFavoriteModels([before[0], before[2], external], before, [
        before[1],
        before[2],
      ]),
    ).toEqual([before[0], before[1], before[2], external]);
    expect(
      restoreFavoriteModels([external], before, [before[1], before[2]]),
    ).toEqual([external, before[1], before[2]]);
    expect(
      restoreFavoriteModels([before[0], before[3], external], before, []),
    ).toEqual([before[0], before[3], external]);
  });
  it("matches IDs, provider labels and loaded names without changing order", () => {
    const models = [
      { provider: "openai" as const, id: "shared" },
      { provider: "openrouter" as const, id: "vendor/alpha" },
      { provider: "lmstudio" as const, id: "local-beta" },
    ];
    const names = new Map([
      [modelKey("openrouter", "vendor/alpha"), "Vision Example"],
    ]);
    expect(filterSavedModels(models, "OPENROUTER vision", names)).toEqual([
      models[1],
    ]);
    expect(filterSavedModels(models, "studio BETA", names)).toEqual([
      models[2],
    ]);
    expect(filterSavedModels(models, "unmatched", names)).toEqual([]);
    expect(filterSavedModels(models, "", names)).toEqual(models);
    expect(filterSavedModels(models, "vision", new Map())).toEqual([]);
  });
  it("removes only selected provider/model pairs, preserving order and other data", () => {
    const models = [
      { provider: "openai" as const, id: "same" },
      { provider: "openrouter" as const, id: "same" },
      { provider: "lmstudio" as const, id: "third" },
    ];
    expect(
      removeFavoriteModels(models, [
        { provider: "openrouter", id: "same" },
        { provider: "openai", id: "missing" },
      ]),
    ).toEqual([models[0], models[2]]);
    expect(models).toHaveLength(3);
    expect(removeFavoriteModels(models, [])).toEqual(models);
  });
});
