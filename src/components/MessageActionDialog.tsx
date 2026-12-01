import { useId, useLayoutEffect, useRef, useState } from "react";
import { Cpu, Info, RefreshCw, X } from "lucide-react";
import { interpolate, translate, type Locale } from "../i18n";
import { labels, type ProviderConfig } from "../types";
import type { RequestSnapshot } from "../request-config";
import { ModelSelector, type ModelGroup } from "./ModelSelector";
import type { ModelOption } from "../model-options";
import type { ProviderId } from "../types";
import type { FrequentModelSort, ModelReference, ModelSelection } from "../model-preferences";

export function MessageActionDialog({
  locale,
  kind,
  current,
  original,
  branchCount,
  onClose,
  onConfirm,
  groups,
  favorites,
  selections,
  onToggleFavorite,
  onMoveFavorite,
  onRemoveFavorites,
  onRestoreFavorites,
  onRemoveUsage,
  onClearUsage,
  frequentSort,
  onFrequentSort,
  onLoad,
  onSettings,
  snapshotFor,
  unavailableReason,
  autoFocusSearch,
}: {
  locale: Locale;
  kind: "retry" | "edit" | "delete";
  current: Readonly<ProviderConfig>;
  original?: RequestSnapshot;
  branchCount?: number;
  onClose: () => void;
  onConfirm: (original?: RequestSnapshot) => void;
  groups: ModelGroup[];
  favorites: ModelReference[];
  selections: ModelSelection[];
  onToggleFavorite: (provider: ProviderId, id: string) => void;
  onMoveFavorite: (provider: ProviderId, id: string, direction: -1 | 1) => void;
  onRemoveFavorites: (selected: ModelReference[]) => Promise<boolean>;
  onRestoreFavorites: (before: ModelReference[], removed: ModelReference[]) => Promise<"saved" | "limit" | "failed">;
  onRemoveUsage: (provider: ProviderId, id: string) => void;
  onClearUsage: () => Promise<boolean>;
  frequentSort: FrequentModelSort;
  onFrequentSort: (value: FrequentModelSort) => void;
  onLoad: (provider: ProviderId) => Promise<ModelOption[]>;
  onSettings: (provider?: ProviderId) => void;
  snapshotFor: (provider: ProviderId, option: ModelOption) => RequestSnapshot;
  unavailableReason: (snapshot?: RequestSnapshot) => string | undefined;
  autoFocusSearch: boolean;
}) {
  const t = (text: string) => translate(locale, text);
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const distinctOriginal = original && (original.provider !== current.id || original.model !== current.model) ? original : undefined;
  const [choice, setChoice] = useState<"current" | "original" | "custom">(() => unavailableReason() && distinctOriginal && !unavailableReason(distinctOriginal) ? "original" : "current");
  const [custom, setCustom] = useState<RequestSnapshot>();
  const selected = choice === "original" ? distinctOriginal : choice === "custom" ? custom : undefined;
  const disabledReason = unavailableReason(selected);
  const currentUnavailable = unavailableReason();
  const originalUnavailable = distinctOriginal && unavailableReason(distinctOriginal);
  const submitting = useRef(false);
  const chooseModel = (provider: ProviderId, option: ModelOption) => {
    const snapshot = snapshotFor(provider, option);
    if (snapshot.provider === current.id && snapshot.model === current.model) setChoice("current");
    else if (distinctOriginal && snapshot.provider === distinctOriginal.provider && snapshot.model === distinctOriginal.model) setChoice("original");
    else { setCustom(snapshot); setChoice("custom"); }
  };
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`workspace-dialog message-action-dialog${kind === "retry" ? " retry-dialog" : ""}`}
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="workspace-panel">
        <div className="workspace-dialog-heading">
          {kind === "retry" && <span className="retry-heading-icon" aria-hidden="true"><RefreshCw size={20} /></span>}
          <h2 id={title}>
            {t(
              kind === "retry"
                ? "Retry reply?"
                : kind === "delete"
                  ? "Delete branch?"
                  : "Replace current draft?",
            )}
          </h2>
          {kind === "retry" && <button className="icon retry-close" type="button" aria-label={t("Close")} onClick={onClose}><X size={18} aria-hidden="true" /></button>}
        </div>
        {kind === "retry" ? (
          <>
            <p id={description}>
              {t(
                "A new request may incur charges. Earlier replies stay in this chat.",
              )}
            </p>
            <fieldset className="retry-choices">
              <legend>{t("Choose a model")}</legend>
              <label data-selected={choice === "current"} data-disabled={Boolean(currentUnavailable)}>
                <input
                  type="radio"
                  name="retry-model"
                  checked={choice === "current"}
                  disabled={Boolean(currentUnavailable)}
                  onChange={() => setChoice("current")}
                />
                <Cpu className="retry-model-icon" size={19} aria-hidden="true" />
                <span>
                  <strong>{t("Current model")}</strong>
                  <small>
                    {labels[current.id]} · {current.model || t("Choose model")}
                  </small>
                  {currentUnavailable && <small>{t(currentUnavailable)}</small>}
                </span>
              </label>
              {distinctOriginal && (
                <label data-selected={choice === "original"} data-disabled={Boolean(originalUnavailable)}>
                  <input
                    type="radio"
                    name="retry-model"
                    checked={choice === "original"}
                    disabled={Boolean(originalUnavailable)}
                    onChange={() => setChoice("original")}
                  />
                  <Cpu className="retry-model-icon" size={19} aria-hidden="true" />
                  <span>
                    <strong>{t("Original model")}</strong>
                    <small>
                      {labels[distinctOriginal.provider]} · {distinctOriginal.model}
                    </small>
                    {originalUnavailable && <small>{t(originalUnavailable)}</small>}
                  </span>
                </label>
              )}
              {custom && (
                <label data-selected={choice === "custom"} data-disabled={Boolean(unavailableReason(custom))}>
                  <input type="radio" name="retry-model" checked={choice === "custom"} disabled={Boolean(unavailableReason(custom))} onChange={() => setChoice("custom")} />
                  <Cpu className="retry-model-icon" size={19} aria-hidden="true" />
                  <span><strong>{t("Selected model")}</strong><small>{labels[custom.provider]} · {custom.model}</small>{unavailableReason(custom) && <small>{t(unavailableReason(custom)!)}</small>}</span>
                </label>
              )}
            </fieldset>
            <div className="retry-model-selector">
              <ModelSelector locale={locale} autoFocusSearch={autoFocusSearch} triggerLabel="Choose another model" provider={selected?.provider ?? current.id} selected={{ id: selected?.model ?? current.model }} groups={groups} favorites={favorites} selections={selections} onToggleFavorite={onToggleFavorite} onMoveFavorite={onMoveFavorite} onRemoveFavorites={onRemoveFavorites} onRestoreFavorites={onRestoreFavorites} onRemoveUsage={onRemoveUsage} onClearUsage={onClearUsage} frequentSort={frequentSort} onFrequentSort={onFrequentSort} onLoad={onLoad} onSelect={chooseModel} unavailableReason={(provider, option) => unavailableReason(snapshotFor(provider, option))} onSettings={onSettings} />
            </div>
            {distinctOriginal && (
              <p className="hint retry-note">
                <Info size={16} aria-hidden="true" />
                <span>
                {t(
                  "The original model uses its current provider connection and key.",
                )}
                </span>
              </p>
            )}
          </>
        ) : kind === "delete" ? (
          <p id={description}>
            {branchCount === 1
              ? t("Delete this message? This cannot be undone.")
              : interpolate(
                  t(
                    "Delete this branch and its {name} messages? This cannot be undone.",
                  ),
                  String(branchCount ?? 0),
                )}
          </p>
        ) : (
          <p id={description}>
            {t(
              "Your current draft and attachments will be kept so you can restore them by cancelling the edit. The original message remains unchanged.",
            )}
          </p>
        )}
        <div className="button-row">
          <button
            className="secondary"
            type="button"
            autoFocus
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button
            className="primary"
            type="button"
            disabled={kind === "retry" && Boolean(disabledReason)}
            onClick={() => { if (submitting.current) return; submitting.current = true; onConfirm(selected); }}
          >
            {t(
              kind === "retry"
                ? "Retry reply"
                : kind === "delete"
                  ? "Delete branch"
                  : "Edit message",
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
