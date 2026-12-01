import { labels, providerIds, type ProviderId } from "./types";
import type { ModelOption } from "./model-options";
import { normalizeSearch, searchTerms } from "./search-highlight";

export type ModelReference = { provider: ProviderId; id: string };
export type ModelSelection = ModelReference & {
  count: number;
  lastSelected: number;
};
export type ModelPriceFilter = "all" | "zero" | "paid" | "unknown";
const validReference = (value: unknown): value is ModelReference => {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<ModelReference>;
  return (
    providerIds.includes(row.provider as ProviderId) &&
    typeof row.id === "string" &&
    !!row.id.trim() &&
    row.id.length <= 512
  );
};
export const modelKey = (provider: ProviderId, id: string) =>
  JSON.stringify([provider, id]);
export function cleanFavorites(value: unknown): ModelReference[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter(validReference)
    .filter((row) => {
      const key = modelKey(row.provider, row.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 100)
    .map(({ provider, id }) => ({ provider, id }));
}
export function cleanSelections(value: unknown): ModelSelection[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter(validReference)
    .filter((row) => {
      const selection = row as ModelSelection;
      const key = modelKey(row.provider, row.id);
      if (
        seen.has(key) ||
        !Number.isSafeInteger(selection.count) ||
        selection.count < 1 ||
        selection.count > 1_000_000 ||
        !Number.isFinite(selection.lastSelected) ||
        selection.lastSelected < 0
      )
        return false;
      seen.add(key);
      return true;
    })
    .slice(0, 100)
    .map((row) => ({
      provider: row.provider,
      id: row.id,
      count: (row as ModelSelection).count,
      lastSelected: (row as ModelSelection).lastSelected,
    }));
}
export function recordModelSelection(
  rows: ModelSelection[],
  provider: ProviderId,
  id: string,
  now = Date.now(),
): ModelSelection[] {
  if (!validReference({ provider, id })) return rows;
  const previous = rows.find(
    (row) => row.provider === provider && row.id === id,
  );
  return [
    {
      provider,
      id,
      count: Math.min((previous?.count ?? 0) + 1, 1_000_000),
      lastSelected: now,
    },
    ...rows.filter((row) => row.provider !== provider || row.id !== id),
  ].slice(0, 100);
}
export function matchesPrice(
  option: ModelOption,
  filter: ModelPriceFilter,
): boolean {
  if (filter === "all") return true;
  if (!option.pricing) return filter === "unknown";
  if (filter === "unknown") return false;
  const zero = option.pricing.input === 0 && option.pricing.output === 0;
  return filter === "zero" ? zero : !zero;
}

export type FrequentModelSort = "most" | "recent" | "model";
export function cleanFrequentSort(value: unknown): FrequentModelSort {
  return value === "recent" || value === "model" ? value : "most";
}
export function sortModelSelections(
  rows: ModelSelection[],
  sort: FrequentModelSort,
): ModelSelection[] {
  const byId = (a: ModelSelection, b: ModelSelection) =>
    a.id.localeCompare(b.id) || a.provider.localeCompare(b.provider);
  return [...rows].sort((a, b) =>
    sort === "model"
      ? byId(a, b)
      : sort === "recent"
        ? b.lastSelected - a.lastSelected || b.count - a.count || byId(a, b)
        : b.count - a.count || b.lastSelected - a.lastSelected || byId(a, b),
  );
}
export function moveFavorite(
  rows: ModelReference[],
  provider: ProviderId,
  id: string,
  direction: -1 | 1,
): ModelReference[] {
  const index = rows.findIndex(
    (row) => row.provider === provider && row.id === id,
  );
  const target = index + direction;
  if (index < 0 || target < 0 || target >= rows.length) return rows;
  const result = [...rows];
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}
export type PriceRangeInputs = {
  inputMin: string;
  inputMax: string;
  outputMin: string;
  outputMax: string;
};
export type PriceRange = {
  inputMin?: number;
  inputMax?: number;
  outputMin?: number;
  outputMax?: number;
};
export function parsePriceRange(inputs: PriceRangeInputs): {
  active: boolean;
  bounds?: PriceRange;
  error?: "invalid" | "order";
  invalidFields?: Array<keyof PriceRangeInputs>;
} {
  const bounds: PriceRange = {};
  let active = false;
  for (const key of [
    "inputMin",
    "inputMax",
    "outputMin",
    "outputMax",
  ] as const) {
    const text = inputs[key].trim();
    if (!text) continue;
    active = true;
    if (
      !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ||
      !Number.isFinite(Number(text))
    )
      return { active, error: "invalid", invalidFields: [key] };
    bounds[key] = Number(text);
  }
  const invalidFields: Array<keyof PriceRangeInputs> = [];
  if (
    bounds.inputMin !== undefined &&
    bounds.inputMax !== undefined &&
    bounds.inputMin > bounds.inputMax
  )
    invalidFields.push("inputMin", "inputMax");
  if (
    bounds.outputMin !== undefined &&
    bounds.outputMax !== undefined &&
    bounds.outputMin > bounds.outputMax
  )
    invalidFields.push("outputMin", "outputMax");
  if (invalidFields.length) return { active, error: "order", invalidFields };
  return { active, bounds };
}
export function matchesPriceRange(
  option: ModelOption,
  bounds: PriceRange,
): boolean {
  if (!option.pricing) return false;
  const input = option.pricing.input * 1_000_000;
  const output = option.pricing.output * 1_000_000;
  if (!Number.isFinite(input) || !Number.isFinite(output)) return false;
  const below = (a: number, b: number) =>
    a < b && b - a > Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)) * 4;
  const above = (a: number, b: number) =>
    a > b && a - b > Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)) * 4;
  return (
    (bounds.inputMin === undefined || !below(input, bounds.inputMin)) &&
    (bounds.inputMax === undefined || !above(input, bounds.inputMax)) &&
    (bounds.outputMin === undefined || !below(output, bounds.outputMin)) &&
    (bounds.outputMax === undefined || !above(output, bounds.outputMax))
  );
}

/** Search only locally saved models; names are supplied by loaded catalogs. */
export function filterSavedModels<T extends ModelReference>(
  rows: readonly T[],
  query: string,
  names: ReadonlyMap<string, string>,
): T[] {
  const terms = searchTerms(query);
  if (!terms.length) return [...rows];
  return rows.filter((row) => {
    const label = normalizeSearch(`${labels[row.provider]} ${row.provider} ${row.id} ${names.get(modelKey(row.provider, row.id)) ?? ""}`);
    return terms.every((term) => label.includes(term));
  });
}

/** Remove exactly the confirmed provider/model pairs and preserve all other order. */
export function removeFavoriteModels(
  rows: ModelReference[],
  selected: readonly ModelReference[],
): ModelReference[] {
  const keys = new Set(selected.map((row) => modelKey(row.provider, row.id)));
  return rows.filter((row) => !keys.has(modelKey(row.provider, row.id)));
}

/** Restore removed entries around surviving neighbors without undoing later edits. */
export function restoreFavoriteModels(
  current: readonly ModelReference[],
  before: readonly ModelReference[],
  removed: readonly ModelReference[],
): ModelReference[] {
  const result = [...current];
  const removedKeys = new Set(removed.map((item) => modelKey(item.provider, item.id)));
  for (let index = 0; index < before.length; index++) {
    const item = before[index];
    const key = modelKey(item.provider, item.id);
    if (!removedKeys.has(key) || result.some((row) => modelKey(row.provider, row.id) === key)) continue;
    let position = -1;
    for (let next = index + 1; next < before.length; next++) {
      const nextKey = modelKey(before[next].provider, before[next].id);
      position = result.findIndex((row) => modelKey(row.provider, row.id) === nextKey);
      if (position >= 0) break;
    }
    if (position < 0) {
      for (let previous = index - 1; previous >= 0; previous--) {
        const previousKey = modelKey(before[previous].provider, before[previous].id);
        const found = result.findIndex((row) => modelKey(row.provider, row.id) === previousKey);
        if (found >= 0) { position = found + 1; break; }
      }
    }
    result.splice(position < 0 ? result.length : position, 0, item);
  }
  return result;
}
