import { providerIds, type ProviderId } from "./types";
import type { ModelOption } from "./model-options";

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
