import { compactModelName, type ModelOption } from "./model-options";
import { labels, type ProviderId } from "./types";

/** Match all query terms across the provider, display name, and full model ID. */
export function filterModels(provider: ProviderId, options: readonly ModelOption[], query: string): ModelOption[] {
  const normalize = (value: string) => value.normalize("NFKD").toLowerCase();
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [...options];
  return options.filter(option => {
    const searchable = normalize(`${labels[provider]} ${provider} ${compactModelName(option)} ${option.id}`);
    return terms.every(term => searchable.includes(term));
  });
}
