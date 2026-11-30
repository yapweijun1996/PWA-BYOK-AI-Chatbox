import { useId, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Check, ChevronDown, CircleAlert, Cpu, Layers2, Sparkles, X } from "lucide-react";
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
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(true);
  const loadingRef = useRef(false);
  const generation = useRef(0);
  const pendingMore = useRef<{ provider: ProviderId; offset: number } | undefined>(undefined);
  const headingId = useId();
  const id = useId();
  const searchHelpId = useId();
  const keyboardHelpId = useId();
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState<ProviderId>();
  const [limits, setLimits] = useState<Partial<Record<ProviderId, number>>>({});
  const [announcement, setAnnouncement] = useState("");
  const name = selected ? compactModelName(selected) : t("Choose model");
  const keyword = query.trim();
  const matches = [...groups].sort((a, b) => Number(b.provider === provider) - Number(a.provider === provider)).map((group) => ({
    ...group,
    options: filterModels(group.provider, group.options, keyword),
  }));
  const matchCount = matches.reduce((total, group) => total + group.options.length, 0);
  const resultAnnouncement = keyword ? t(matchCount === 1 ? "{count} matching model" : "{count} matching models").replace("{count}", String(matchCount)) : "";
  useLayoutEffect(() => {
    const pending = pendingMore.current;
    if (!pending || !dialog.current?.open) return;
    const group = Array.from(dialog.current.querySelectorAll<HTMLElement>(".model-results section"))
      .find((element) => element.dataset.provider === pending.provider);
    group?.querySelectorAll<HTMLButtonElement>(".model-option")[pending.offset]?.focus();
    pendingMore.current = undefined;
  }, [limits]);
  const moveModelFocus = (direction: 1 | -1, current?: HTMLElement) => {
    const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>(".model-option") ?? []);
    if (!buttons.length) return;
    const index = current ? buttons.indexOf(current as HTMLButtonElement) : -1;
    const next = index < 0 ? (direction === 1 ? 0 : buttons.length - 1) : index + direction;
    buttons[next]?.focus();
  };
  const load = async (id: ProviderId) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    const requestGeneration = generation.current;
    setLoading(id);
    setNotice("");
    setAnnouncement(t("Loading models for {provider}.").replace("{provider}", labels[id]));
    try {
      const options = await onLoad(id);
      if (requestGeneration !== generation.current) return;
      if (!options.length) {
        setNotice("No models were listed. Enter the model ID in Providers.");
        setAnnouncement(t("No models were listed. Enter the model ID in Providers."));
      } else {
        setAnnouncement(t(options.length === 1 ? "Loaded one model for {provider}." : "Loaded {count} models for {provider}.").replace("{count}", String(options.length)).replace("{provider}", labels[id]));
      }
    } catch (error) {
      if (requestGeneration !== generation.current) return;
      const message = error instanceof Error ? error.message : "Something went wrong.";
      setNotice(message);
      setAnnouncement(translateNotice(locale, message));
    } finally {
      loadingRef.current = false;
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
          triggerLabel ? `${t(triggerLabel)} · ${labels[provider]} · ${name}` : topbarStatus
            ? `${labels[provider]} · ${modelId || name} · ${t(topbarStatus)}`
            : selected?.id || name
        }
        aria-label={
          triggerLabel ? `${t(triggerLabel)} · ${labels[provider]} · ${name}` : topbarStatus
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
          setAnnouncement("");
          generation.current++;
          restoreFocus.current = true;
          dialog.current?.showModal();
          if (autoFocusSearch) search.current?.focus();
          else heading.current?.focus();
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
        onCancel={(event) => event.stopPropagation()}
        onClose={() => { if (dialog.current?.open) return; generation.current++; if (restoreFocus.current && trigger.current?.isConnected) trigger.current.focus(); }}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="model-dialog-content">
          <div className="model-dialog-heading">
            <h2 id={headingId} ref={heading} tabIndex={-1}>{t("Choose model")}</h2>
            <button
              className="icon"
              type="button"
              aria-label={t("Close model selector")}
              onClick={() => dialog.current?.close()}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
          <div className="model-search-block"><input
            className="model-search"
            ref={search}
            type="search"
            aria-label={t("Search models")}
            aria-describedby={`${searchHelpId} ${keyboardHelpId}`}
            placeholder={t("Search models")}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setLimits({}); }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
              if (event.key === "ArrowDown" && !event.nativeEvent.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); moveModelFocus(1); }
              if (event.key === "Escape" && query && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); setQuery(""); setLimits({}); }
            }}
          />
          <p id={keyboardHelpId} className={autoFocusSearch ? "model-keyboard-hint" : "visually-hidden"}>{t("Press Down Arrow to focus the first model. Use Up and Down to move between models; use Tab for provider actions and Show more models.")}</p></div>
          <p className="visually-hidden" role="status" aria-atomic="true">{resultAnnouncement}</p>
          <p className="visually-hidden" role="status" aria-atomic="true">{announcement}</p>
          {notice && (
            <p className="hint model-load-notice">
              {translateNotice(locale, notice)}
            </p>
          )}
          <div className="model-results">
            <p id={searchHelpId} className="hint model-search-hint">{t("Search covers configured and loaded models. Load a provider to search its list.")}</p>
            {keyword && <p className="hint model-match-count" aria-hidden="true">{resultAnnouncement}</p>}
            {keyword && matchCount === 0 && (
              <p className="hint">
                {t(
                  "No matching models in loaded lists. Change the search or load a provider.",
                )}
              </p>
            )}
            {matches
              .map((group) => {
                const modelCountLabel = t(group.options.length === 1 ? "{count} model" : "{count} models").replace("{count}", String(group.options.length));
                return (
                <section
                  key={group.provider}
                  aria-label={labels[group.provider]}
                  aria-busy={loading === group.provider || undefined}
                  data-provider={group.provider}
                >
                  <div className="model-group-heading">
                    <div className="model-group-identity"><span className="model-group-icon" aria-hidden="true"><Layers2 size={15} /></span><h3>{labels[group.provider]}</h3><span className="model-count"><span className="model-count-full" aria-hidden="true">{modelCountLabel}</span><span className="model-count-short" aria-hidden="true">{group.options.length}</span><span className="visually-hidden">{modelCountLabel}</span></span></div>
                      <button
                        className="secondary model-load"
                        type="button"
                        aria-disabled={Boolean(loading)}
                        aria-label={`${t(loading === group.provider ? "Loading models…" : "Load models")} · ${labels[group.provider]}`}
                        onClick={() => void load(group.provider)}
                      >
                        {loading === group.provider
                          ? t("Loading models…")
                          : t("Load models")}
                      </button>
                  </div>
                  {group.options.slice(0, limits[group.provider] ?? 30).map((option, index) => {
                    const active =
                      group.provider === provider && option.id === selected?.id;
                    const unavailable = unavailableReason?.(group.provider, option);
                    const optionName = compactModelName(option);
                    const reasonId = `${id}-${group.provider}-${index}-reason`;
                    const capabilitiesId = `${id}-${group.provider}-${index}-capabilities`;
                    const capabilities = option.vision || option.reasoning;
                    return (
                      <button
                        className="model-option"
                        type="button"
                        key={option.id}
                        aria-current={active ? "true" : undefined}
                        aria-disabled={Boolean(unavailable)}
                        aria-label={`${optionName}${optionName === option.id ? "" : ` · ${option.id}`} · ${labels[group.provider]}`}
                        aria-describedby={[unavailable && reasonId, capabilities && capabilitiesId].filter(Boolean).join(" ") || undefined}
                        title={unavailable ? t(unavailable) : undefined}
                        onClick={() => {
                          if (unavailable) return;
                          onSelect(group.provider, option);
                          dialog.current?.close();
                        }}
                        onKeyDown={(event) => {
                          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            moveModelFocus(event.key === "ArrowDown" ? 1 : -1, event.currentTarget);
                          }
                        }}
                      >
                        <span className="model-option-icon" aria-hidden="true"><Cpu size={16} /></span>
                        <span className="model-option-content">
                          <strong>{optionName}</strong>
                          {optionName !== option.id && <code>{option.id}</code>}
                          {unavailable && <small id={reasonId} className="model-unavailable"><CircleAlert size={14} aria-hidden="true" />{t(unavailable)}</small>}
                          {(option.vision || option.reasoning) && (
                            <small id={capabilitiesId} className="model-capabilities">
                              {[
                                option.vision && t("Image input"),
                                option.reasoning && t("Reasoning"),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          )}
                        </span>
                        {active && <span className="model-option-selected" aria-hidden="true"><Check size={14} />{t("Selected")}</span>}
                      </button>
                    );
                  })}
                  {group.options.length > (limits[group.provider] ?? 30) && <button type="button" className="secondary model-show-more" aria-label={`${t("Show more models")} · ${labels[group.provider]}`} onClick={() => { const offset = limits[group.provider] ?? 30; pendingMore.current = { provider: group.provider, offset }; setLimits(current => ({ ...current, [group.provider]: offset + 30 })); setAnnouncement(t("Showing {shown} of {total} models for {provider}.").replace("{shown}", String(Math.min(offset + 30, group.options.length))).replace("{total}", String(group.options.length)).replace("{provider}", labels[group.provider])); }}>{t("Show more models")}</button>}
                </section>
                );
              })}
          </div>
          <button
            className="secondary model-settings"
            type="button"
            onClick={() => {
              restoreFocus.current = false;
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
