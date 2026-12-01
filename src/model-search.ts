import { compactModelName, type ModelOption } from "./model-options";
import { labels, type ProviderId } from "./types";
import { normalizeSearch, searchTerms } from "./search-highlight";

export type IndexedModel = { option: ModelOption; searchable: string };

/** Build once per catalog, rather than normalizing every model on every keystroke. */
export function indexModels(
  provider: ProviderId,
  options: readonly ModelOption[],
): IndexedModel[] {
  return options.map((option) => ({
    option,
    searchable: normalizeSearch(
      `${labels[provider]} ${provider} ${compactModelName(option)} ${option.id}`,
    ),
  }));
}

export function searchModelIndex(
  index: readonly IndexedModel[],
  query: string,
): ModelOption[] {
  const terms = searchTerms(query);
  if (!terms.length) return index.map(({ option }) => option);
  const results: ModelOption[] = [];
  for (const { option, searchable } of index) {
    if (terms.every((term) => searchable.includes(term))) results.push(option);
  }
  return results;
}

/** Match all query terms across the provider, display name, and full model ID. */
export function filterModels(
  provider: ProviderId,
  options: readonly ModelOption[],
  query: string,
): ModelOption[] {
  return searchModelIndex(indexModels(provider, options), query);
}
