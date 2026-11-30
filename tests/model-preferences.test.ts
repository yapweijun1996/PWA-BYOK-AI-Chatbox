import { describe, expect, it } from "vitest";
import {
  cleanFavorites,
  cleanSelections,
  matchesPrice,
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
