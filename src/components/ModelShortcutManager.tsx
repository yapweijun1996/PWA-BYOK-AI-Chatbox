import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from "lucide-react";
import { translate, type Locale } from "../i18n";
import {
  modelKey,
  type FrequentModelSort,
  type ModelReference,
  type ModelSelection,
} from "../model-preferences";
import { labels, type ProviderId } from "../types";

function ModelManageIdentity({
  id,
  description,
  locale,
}: {
  id: string;
  description: string;
  locale: Locale;
}) {
  const t = (text: string) => translate(locale, text);
  return (
    <div className="model-manage-identity">
      {id.length > 28 ? (
        <details className="model-identity-details">
          <summary
            aria-label={t("Toggle full model ID for {model}").replace(
              "{model}",
              `${id} · ${description}`,
            )}
          >
            <strong className="model-identity-preview" aria-hidden="true">
              {id}
            </strong>
            <span className="model-identity-toggle" aria-hidden="true">
              <span className="model-identity-more">{t("Show full ID")}</span>
              <span className="model-identity-less">{t("Hide full ID")}</span>
            </span>
          </summary>
          <code>{id}</code>
        </details>
      ) : (
        <strong>{id}</strong>
      )}
      <small>{description}</small>
    </div>
  );
}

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
  const managerSummary = useRef<HTMLElement>(null);
  const focusAfterClear = useRef(false);
  const focusAfterRemoval = (button: HTMLButtonElement, remaining: boolean) => {
    const row = button.closest(".model-manage-row");
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
    const nextButton = neighbor?.querySelector<HTMLButtonElement>(
      ".model-manage-actions button",
    );
    if (nextButton) nextButton.focus();
    else if (remaining) managerSummary.current?.focus();
    else
      requestAnimationFrame(() => {
        if (managerSummary.current?.isConnected) managerSummary.current.focus();
        else focusSearch();
      });
  };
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
  useLayoutEffect(() => {
    if (!focusAfterClear.current || confirmClear || clearing) return;
    focusAfterClear.current = false;
    if (managerSummary.current?.isConnected) managerSummary.current.focus();
    else focusSearch();
  }, [clearing, confirmClear, favorites.length, focusSearch]);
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
          <summary ref={managerSummary}>{t("Manage model shortcuts")}</summary>
          {manageOpen && (
            <div className="model-manage-body">
              <p className="model-manage-mobile-hint">
                {t("Close management to return to models.")}
              </p>
              {favorites.length > 0 && (
                <div className="model-manage-group">
                  <details className="model-manage-section" open>
                    <summary>
                      <ChevronRight size={16} aria-hidden="true" />
                      <h3>{t("Favorite models")}</h3>
                      <span aria-hidden="true">{favorites.length}</span>
                    </summary>
                    <p>{t("Use the arrows to set the shortcut order.")}</p>
                    <div className="model-manage-list">
                      {favorites.map((item, index) => (
                        <div
                          className="model-manage-row"
                          key={modelKey(item.provider, item.id)}
                        >
                          <ModelManageIdentity
                            id={item.id}
                            description={labels[item.provider]}
                            locale={locale}
                          />
                          <div className="model-manage-actions">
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
                              <ArrowUp size={18} aria-hidden="true" />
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
                              <ArrowDown size={18} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={t(
                                "Remove {model} from favorites",
                              ).replace(
                                "{model}",
                                `${item.id} · ${labels[item.provider]}`,
                              )}
                              onClick={(event) => {
                                focusAfterRemoval(
                                  event.currentTarget,
                                  favorites.length > 1 || selections.length > 0,
                                );
                                onToggleFavorite(item.provider, item.id);
                              }}
                            >
                              <Trash2 size={18} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              )}
              {selections.length > 0 && (
                <div className="model-manage-group">
                  <details className="model-manage-section" open>
                    <summary>
                      <ChevronRight size={16} aria-hidden="true" />
                      <h3>{t("Frequently used")}</h3>
                      <span aria-hidden="true">{selections.length}</span>
                    </summary>
                    <label className="model-sort-label">
                      {t("Sort usage by")}
                      <select
                        aria-label={t("Sort usage by")}
                        value={frequentSort}
                        onChange={(event) => {
                          onFrequentSort(
                            event.target.value as FrequentModelSort,
                          );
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
                          <ModelManageIdentity
                            id={item.id}
                            locale={locale}
                            description={`${labels[item.provider]} · ${t(item.count === 1 ? "{count} attempt" : "{count} attempts").replace("{count}", String(item.count))}`}
                          />
                          <div className="model-manage-actions">
                            <button
                              type="button"
                              aria-label={t("Remove usage for {model}").replace(
                                "{model}",
                                `${item.id} · ${labels[item.provider]}`,
                              )}
                              onClick={(event) => {
                                focusAfterRemoval(
                                  event.currentTarget,
                                  favorites.length > 0 || selections.length > 1,
                                );
                                onRemoveUsage(item.provider, item.id);
                              }}
                            >
                              <Trash2 size={18} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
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
                              focusAfterClear.current = true;
                              setConfirmClear(false);
                              setClearError(false);
                              announce(t("Model usage history cleared."));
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
