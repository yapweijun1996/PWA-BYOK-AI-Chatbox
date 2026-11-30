import { useId, useRef, useState } from "react";
import type { RefObject } from "react";
import { Check, ChevronDown, Sparkles, X } from "lucide-react";
import { translate, translateNotice } from "../i18n";
import type { Locale } from "../i18n";
import { compactModelName } from "../model-options";
import { filterModels } from "../model-search";
import type { ModelOption } from "../model-options";
import { labels } from "../types";
import type { ProviderId } from "../types";

export type ModelGroup = { provider: ProviderId; options: ModelOption[] };

export function ModelSelector({
  locale,
  autoFocusSearch,
  provider,
  selected,
  groups,
  onLoad,
  onSelect,
  onSettings,
  triggerRef,
  topbarStatus,
  modelId,
  unavailableReason,
  triggerLabel,
}: {
  locale: Locale;
  autoFocusSearch: boolean;
  provider: ProviderId;
  selected?: ModelOption;
  groups: ModelGroup[];
  onLoad: (provider: ProviderId) => Promise<ModelOption[]>;
  onSelect: (provider: ProviderId, option: ModelOption) => void;
  onSettings: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  topbarStatus?: string;
  modelId?: string;
  unavailableReason?: (provider: ProviderId, option: ModelOption) => string | undefined;
  triggerLabel?: string;
}) {
  const t = (text: string) => translate(locale, text);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const id = useId();
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState<ProviderId>();
  const [limits, setLimits] = useState<Partial<Record<ProviderId, number>>>({});
  const name = selected ? compactModelName(selected) : t("Choose model");
  const keyword = query.trim();
  const matches = [...groups].sort((a, b) => Number(b.provider === provider) - Number(a.provider === provider)).map((group) => ({
    ...group,
    options: filterModels(group.provider, group.options, keyword),
  }));
  const matchCount = matches.reduce((total, group) => total + group.options.length, 0);
  const load = async (id: ProviderId) => {
    if (loading) return;
    setLoading(id);
    setNotice("");
    try {
      const options = await onLoad(id);
      if (!options.length)
        setNotice("No models were listed. Enter the model ID in Providers.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setLoading(undefined);
    }
  };

  return (
    <>
      <button
        className={`model-pill${topbarStatus ? " topbar-model" : ""}`}
        data-model-id={modelId}
        type="button"
        ref={(element) => {
          trigger.current = element;
          if (triggerRef) triggerRef.current = element;
        }}
        title={
          triggerLabel ? t(triggerLabel) : topbarStatus
            ? `${labels[provider]} · ${modelId || name} · ${t(topbarStatus)}`
            : selected?.id || name
        }
        aria-label={
          triggerLabel ? t(triggerLabel) : topbarStatus
            ? `${t("Choose model in topbar")} · ${labels[provider]} · ${name} · ${t(topbarStatus)}`
            : selected
              ? `${t("Choose model")} · ${name}`
              : name
        }
        aria-haspopup="dialog"
        aria-controls={id}
        onClick={() => {
          setQuery("");
          setNotice("");
          setLimits({});
          dialog.current?.showModal();
          if (autoFocusSearch) search.current?.focus();
        }}
      >
        {topbarStatus && <Sparkles size={18} aria-hidden="true" />}
        <span>{triggerLabel ? t(triggerLabel) : name}</span>
        {topbarStatus && (
          <span
            className="provider-dot"
            data-state={topbarStatus}
            title={t(topbarStatus)}
          />
        )}
        <ChevronDown size={topbarStatus ? 18 : 15} aria-hidden="true" />
      </button>
      <dialog
        className="model-dialog"
        id={id}
        ref={dialog}
        aria-labelledby={headingId}
        onClose={() => trigger.current?.focus()}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="model-dialog-content">
          <div className="model-dialog-heading">
            <h2 id={headingId}>{t("Choose model")}</h2>
            <button
              className="icon"
              type="button"
              aria-label={t("Close model selector")}
              onClick={() => dialog.current?.close()}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
          <input
            className="model-search"
            ref={search}
            type="search"
            aria-label={t("Search models")}
            placeholder={t("Search models")}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setLimits({}); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
          {notice && (
            <p className="hint" role="status">
              {translateNotice(locale, notice)}
            </p>
          )}
          <div className="model-results">
            <p className="hint model-search-hint">{t("Search covers configured and loaded models. Load a provider to search its list.")}</p>
            {keyword && <p className="hint model-match-count" role="status">{t(matchCount === 1 ? "{count} matching model" : "{count} matching models").replace("{count}", String(matchCount))}</p>}
            {keyword && matchCount === 0 && (
              <p className="hint">
                {t(
                  "No matching models in loaded lists. Change the search or load a provider.",
                )}
              </p>
            )}
            {matches
              .map((group) => (
                <section
                  key={group.provider}
                  aria-label={labels[group.provider]}
                >
                  <div className="model-group-heading">
                    <h3>{labels[group.provider]} <span className="model-count">{t(group.options.length === 1 ? "{count} model" : "{count} models").replace("{count}", String(group.options.length))}</span></h3>
                      <button
                        className="secondary"
                        type="button"
                        disabled={Boolean(loading)}
                        onClick={() => void load(group.provider)}
                      >
                        {loading === group.provider
                          ? t("Loading models…")
                          : t("Load models")}
                      </button>
                  </div>
                  {group.options.slice(0, limits[group.provider] ?? 30).map((option) => {
                    const active =
                      group.provider === provider && option.id === selected?.id;
                    const unavailable = unavailableReason?.(group.provider, option);
                    return (
                      <button
                        className="model-option"
                        type="button"
                        key={option.id}
                        aria-pressed={active}
                        disabled={Boolean(unavailable)}
                        title={unavailable ? t(unavailable) : undefined}
                        onClick={() => {
                          onSelect(group.provider, option);
                          dialog.current?.close();
                        }}
                      >
                        <span>
                          <strong>{compactModelName(option)}</strong>
                          <code>{option.id}</code>
                          {unavailable && <small>{t(unavailable)}</small>}
                          {(option.vision || option.reasoning) && (
                            <small className="model-capabilities">
                              {[
                                option.vision && t("Image input"),
                                option.reasoning && t("Reasoning"),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          )}
                        </span>
                        {active && <Check size={18} aria-hidden="true" />}
                      </button>
                    );
                  })}
                  {group.options.length > (limits[group.provider] ?? 30) && <button type="button" className="secondary model-show-more" onClick={() => setLimits(current => ({ ...current, [group.provider]: (current[group.provider] ?? 30) + 30 }))}>{t("Show more models")}</button>}
                </section>
              ))}
          </div>
          <button
            className="secondary model-settings"
            type="button"
            onClick={() => {
              dialog.current?.close();
              onSettings();
            }}
          >
            {t("Open provider settings")}
          </button>
        </div>
      </dialog>
    </>
  );
}
