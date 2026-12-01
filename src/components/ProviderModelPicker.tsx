import { useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { ModelOption } from "../model-options";
import { filterModels } from "../model-search";
import type { ProviderId } from "../types";

export function ProviderModelPicker({
  provider,
  models,
  onSelect,
  onLoad,
  autoLoad,
  t,
}: {
  provider: ProviderId;
  models: ModelOption[];
  onSelect: (model: ModelOption) => void;
  onLoad: () => Promise<void>;
  autoLoad: boolean;
  t: (text: string) => string;
}) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const started = useRef<ProviderId | undefined>(undefined);
  const loadingRef = useRef(false);
  const load = async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      await onLoad();
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };
  const matches = useMemo(
    () => filterModels(provider, models, query),
    [provider, models, query],
  );
  return (
    <details
      className="settings-model-picker"
      key={provider}
      onToggle={(event) => {
        if (
          event.currentTarget.open &&
          autoLoad &&
          started.current !== provider
        ) {
          started.current = provider;
          void load();
        }
      }}
    >
      <summary>{t("Browse models")}</summary>
      <div className="settings-model-picker-body">
        <label className="settings-model-search">
          <Search size={16} aria-hidden="true" />
          <span className="visually-hidden">{t("Search models")}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search models")}
          />
        </label>
        <p>
          {t(
            "Searches configured and loaded models. Loading does not confirm chat access.",
          )}
        </p>
        <button
          type="button"
          className="secondary"
          disabled={loading}
          onClick={() => void load()}
        >
          {t(loading ? "Loading models…" : "Load models")}
        </button>
        <div
          className="settings-model-results"
          role="group"
          aria-label={t("Models")}
        >
          {matches.slice(0, 50).map((model) => (
            <button
              type="button"
              key={model.id}
              onClick={(event) => {
                onSelect(model);
                event.currentTarget.closest("details")?.removeAttribute("open");
              }}
            >
              <strong>{model.name || model.id}</strong>
              {model.name && model.name !== model.id && (
                <small>{model.id}</small>
              )}
            </button>
          ))}
        </div>
        {!matches.length && (
          <p role="status">
            {t(
              "No matching models in loaded lists. Change the search or load a provider.",
            )}
          </p>
        )}
        {matches.length > 50 && (
          <p role="status">{t("Refine your search to see more models.")}</p>
        )}
      </div>
    </details>
  );
}
