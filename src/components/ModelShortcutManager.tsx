import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { translate, type Locale } from "../i18n";
import {
  modelKey,
  type FrequentModelSort,
  type ModelReference,
  type ModelSelection,
} from "../model-preferences";
import { labels, type ProviderId } from "../types";

export function ModelShortcutManager({
  locale,
  favorites,
  selections,
  frequent,
  frequentSort,
  onToggleFavorite,
  onMoveFavorite,
  onRemoveUsage,
  onClearUsage,
  onFrequentSort,
  focusSearch,
  announce,
}: {
  locale: Locale;
  favorites: ModelReference[];
  selections: ModelSelection[];
  frequent: ModelSelection[];
  frequentSort: FrequentModelSort;
  onToggleFavorite: (provider: ProviderId, id: string) => void;
  onMoveFavorite: (provider: ProviderId, id: string, direction: -1 | 1) => void;
  onRemoveUsage: (provider: ProviderId, id: string) => void;
  onClearUsage: () => Promise<boolean>;
  onFrequentSort: (value: FrequentModelSort) => void;
  focusSearch: () => void;
  announce: (message: string) => void;
}) {
  const t = (text: string) => translate(locale, text);
  const [manageOpen, setManageOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(false);
  const clearPromptId = useId();
  const clearButton = useRef<HTMLButtonElement>(null);
  const cancelClear = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (confirmClear) cancelClear.current?.focus();
  }, [confirmClear]);
  return (
    <>
      {(favorites.length > 0 ||
        selections.length > 0 ||
        confirmClear ||
        clearing) && (
        <details
          className="model-manage"
          open={manageOpen}
          onToggle={(event) => setManageOpen(event.currentTarget.open)}
        >
          <summary>{t("Manage model shortcuts")}</summary>
          {manageOpen && (
            <div className="model-manage-body">
              {favorites.length > 0 && (
                <div className="model-manage-group">
                  <h3>{t("Favorite models")}</h3>
                  <p>{t("Use the arrows to set the shortcut order.")}</p>
                  <div className="model-manage-list">
                    {favorites.map((item, index) => (
                      <div
                        className="model-manage-row"
                        key={modelKey(item.provider, item.id)}
                      >
                        <span>
                          <strong>{item.id}</strong>
                          <small>{labels[item.provider]}</small>
                        </span>
                        <button
                          type="button"
                          aria-label={t("Move {model} up").replace(
                            "{model}",
                            `${item.id} · ${labels[item.provider]}`,
                          )}
                          aria-disabled={index === 0}
                          onClick={() => {
                            if (index > 0)
                              onMoveFavorite(item.provider, item.id, -1);
                          }}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={t("Move {model} down").replace(
                            "{model}",
                            `${item.id} · ${labels[item.provider]}`,
                          )}
                          aria-disabled={index === favorites.length - 1}
                          onClick={() => {
                            if (index < favorites.length - 1)
                              onMoveFavorite(item.provider, item.id, 1);
                          }}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          aria-label={t(
                            "Remove {model} from favorites",
                          ).replace(
                            "{model}",
                            `${item.id} · ${labels[item.provider]}`,
                          )}
                          onClick={() => {
                            focusSearch();
                            onToggleFavorite(item.provider, item.id);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {selections.length > 0 && (
                <div className="model-manage-group">
                  <h3>{t("Frequently used")}</h3>
                  <label className="model-sort-label">
                    {t("Sort usage by")}
                    <select
                      aria-label={t("Sort usage by")}
                      value={frequentSort}
                      onChange={(event) => {
                        onFrequentSort(event.target.value as FrequentModelSort);
                      }}
                    >
                      <option value="most">{t("Most used")}</option>
                      <option value="recent">{t("Most recent")}</option>
                      <option value="model">{t("Model ID")}</option>
                    </select>
                  </label>
                  <div className="model-manage-list">
                    {frequent.map((item) => (
                      <div
                        className="model-manage-row"
                        key={modelKey(item.provider, item.id)}
                      >
                        <span>
                          <strong>{item.id}</strong>
                          <small>
                            {labels[item.provider]} ·{" "}
                            {t(
                              item.count === 1
                                ? "{count} attempt"
                                : "{count} attempts",
                            ).replace("{count}", String(item.count))}
                          </small>
                        </span>
                        <button
                          type="button"
                          aria-label={t("Remove usage for {model}").replace(
                            "{model}",
                            `${item.id} · ${labels[item.provider]}`,
                          )}
                          onClick={() => {
                            focusSearch();
                            onRemoveUsage(item.provider, item.id);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {selections.length > 0 && !confirmClear && (
                <button
                  ref={clearButton}
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setClearError(false);
                    setConfirmClear(true);
                  }}
                >
                  {t("Clear usage history")}
                </button>
              )}
              {confirmClear && (
                <div
                  className="model-clear-confirm"
                  role="group"
                  aria-label={t("Confirm clear usage history")}
                  aria-describedby={clearPromptId}
                >
                  <p id={clearPromptId}>
                    {t(
                      "Clear all model usage counts on this device? Favorites and conversations will be kept.",
                    )}
                  </p>
                  {clearError && (
                    <p role="status">
                      {t("Could not clear usage history. Try again.")}
                    </p>
                  )}
                  <div>
                    <button
                      type="button"
                      className="secondary"
                      ref={cancelClear}
                      aria-describedby={clearPromptId}
                      disabled={clearing}
                      onClick={() => {
                        setConfirmClear(false);
                        setClearError(false);
                        requestAnimationFrame(() =>
                          clearButton.current?.focus(),
                        );
                      }}
                    >
                      {t("Cancel")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={clearing}
                      onClick={() => {
                        if (clearing) return;
                        setClearing(true);
                        void onClearUsage()
                          .then((saved) => {
                            if (!mounted.current) return;
                            if (saved) {
                              setConfirmClear(false);
                              setClearError(false);
                              announce(t("Model usage history cleared."));
                              focusSearch();
                            } else setClearError(true);
                          })
                          .catch(() => {
                            if (mounted.current) setClearError(true);
                          })
                          .finally(() => {
                            if (mounted.current) setClearing(false);
                          });
                      }}
                    >
                      {t(clearing ? "Clearing…" : "Clear usage history")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </details>
      )}
    </>
  );
}
